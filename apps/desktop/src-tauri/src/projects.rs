//! Projects: named groups of repositories, so the tab strip shows one group at a time.
//!
//! Stored in the `workspaces` tables of the database (one row per project, a repository can be
//! in several); removing a repository from the app drops it from its projects. Which project is
//! shown and the tab last used in each one live in the settings table.

use std::collections::HashMap;
use std::path::Path;

use nanomgg_accounts::{Workspace, new_id};
use nanomgg_storage::Storage;
use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::{AppHandle, Manager};

use crate::accounts::storage_err;
use crate::error::{AppError, AppResult};
use crate::repos::RecentRepo;
use crate::state::AppState;

const KEY_VIEW: &str = "projects.view";
const MAX_NAME_CHARS: usize = 60;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    pub repo_ids: Vec<i64>,
}

impl From<Workspace> for Project {
    fn from(w: Workspace) -> Self {
        Self {
            id: w.id,
            name: w.name,
            repo_ids: w.repo_ids,
        }
    }
}

/// What the tab strip shows.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ProjectView {
    /// A project id, `none` (tabs in no project) or `all`; `null` before the first choice.
    pub current: Option<String>,
    /// Tab last used in each project, by project id.
    #[serde(default)]
    pub last_active: HashMap<String, i64>,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ProjectsState {
    pub projects: Vec<Project>,
    pub view: ProjectView,
}

fn clean_name(name: &str) -> AppResult<String> {
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    if name.is_empty() || name.chars().count() > MAX_NAME_CHARS {
        return Err(AppError::InvalidInput(format!(
            "a project name has 1 to {MAX_NAME_CHARS} characters"
        )));
    }
    Ok(name)
}

fn load(db: &Storage) -> AppResult<ProjectsState> {
    Ok(ProjectsState {
        projects: db
            .workspaces()
            .map_err(storage_err)?
            .into_iter()
            .map(Project::from)
            .collect(),
        view: db.get_setting(KEY_VIEW)?.unwrap_or_default(),
    })
}

/// Creates a project (no `id`, or the id of a deleted one that comes back through Undo) or
/// replaces the name and repositories of an existing one.
fn save(db: &Storage, id: Option<String>, name: &str, repo_ids: Vec<i64>) -> AppResult<Project> {
    let name = clean_name(name)?;
    let mut known = Vec::with_capacity(repo_ids.len());
    for repo in repo_ids {
        if !known.contains(&repo) && db.repo(repo)?.is_some() {
            known.push(repo);
        }
    }
    let existing = match &id {
        Some(id) => db.workspace(id).map_err(storage_err)?,
        None => None,
    };
    let saved = match existing {
        Some(w) => db.update_workspace(&Workspace {
            name,
            repo_ids: known,
            ..w
        }),
        None => db.insert_workspace(&Workspace {
            id: id.unwrap_or_else(|| new_id("wsp")),
            name,
            repo_ids: known,
            default_account_id: None,
            created_at: 0,
        }),
    };
    Ok(saved.map_err(storage_err)?.into())
}

#[tauri::command]
#[specta::specta]
pub fn projects_state(app: AppHandle) -> AppResult<ProjectsState> {
    load(&app.state::<AppState>().storage)
}

#[tauri::command]
#[specta::specta]
pub fn project_save(
    app: AppHandle,
    id: Option<String>,
    name: String,
    repo_ids: Vec<i64>,
) -> AppResult<Project> {
    save(&app.state::<AppState>().storage, id, &name, repo_ids)
}

/// Puts a repository in a project or takes it out.
#[tauri::command]
#[specta::specta]
pub fn project_set_member(
    app: AppHandle,
    project_id: String,
    repo_id: i64,
    member: bool,
) -> AppResult<()> {
    let st = app.state::<AppState>();
    if member {
        st.storage.add_repo_to_workspace(&project_id, repo_id)
    } else {
        st.storage
            .remove_repo_from_workspace(&project_id, repo_id)
            .map(|_| ())
    }
    .map_err(storage_err)
}

/// Deletes the group only: its repositories and their tabs stay.
#[tauri::command]
#[specta::specta]
pub fn project_delete(app: AppHandle, id: String) -> AppResult<()> {
    app.state::<AppState>()
        .storage
        .delete_workspace(&id)
        .map_err(storage_err)?;
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub fn projects_set_view(app: AppHandle, view: ProjectView) -> AppResult<()> {
    app.state::<AppState>()
        .storage
        .set_setting(KEY_VIEW, &view)?;
    Ok(())
}

/// Every repository of a project, open or not, in the order they were added.
#[tauri::command]
#[specta::specta]
pub async fn project_repos(app: AppHandle, id: String) -> AppResult<Vec<RecentRepo>> {
    tauri::async_runtime::spawn_blocking(move || {
        let st = app.state::<AppState>();
        let ids = st
            .storage
            .workspace(&id)
            .map_err(storage_err)?
            .map(|w| w.repo_ids)
            .unwrap_or_default();
        let mut out = Vec::with_capacity(ids.len());
        for id in ids {
            if let Some(r) = st.storage.repo(id)? {
                out.push(RecentRepo {
                    exists: Path::new(&r.path).is_dir(),
                    id: r.id,
                    path: r.path,
                    name: r.name,
                    last_opened_at: r.last_opened_at,
                });
            }
        }
        Ok(out)
    })
    .await
    .map_err(|e| AppError::Internal(e.to_string()))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_renames_and_restores_a_project() {
        let db = Storage::open_in_memory().unwrap();
        let a = db.touch_repo("/a", "/a", "a", 1).unwrap().id;
        let b = db.touch_repo("/b", "/b", "b", 2).unwrap().id;

        let p = save(&db, None, "  Game   client ", vec![b, a, b, 999]).unwrap();
        assert_eq!(p.name, "Game client");
        assert_eq!(p.repo_ids, vec![b, a], "duplicates and unknown ids go");

        let renamed = save(&db, Some(p.id.clone()), "Client", vec![a]).unwrap();
        assert_eq!(
            (renamed.id.as_str(), renamed.repo_ids),
            (p.id.as_str(), vec![a])
        );

        assert!(db.delete_workspace(&p.id).unwrap());
        assert!(load(&db).unwrap().projects.is_empty());
        let back = save(&db, Some(p.id.clone()), "Client", vec![a]).unwrap();
        assert_eq!(back.id, p.id);
    }

    #[test]
    fn refuses_empty_long_and_duplicate_names() {
        let db = Storage::open_in_memory().unwrap();
        assert!(save(&db, None, "   ", vec![]).is_err());
        assert!(save(&db, None, &"x".repeat(MAX_NAME_CHARS + 1), vec![]).is_err());
        save(&db, None, "Web", vec![]).unwrap();
        assert!(save(&db, None, "web", vec![]).is_err());
    }

    #[test]
    fn a_forgotten_repository_leaves_its_projects() {
        let db = Storage::open_in_memory().unwrap();
        let a = db.touch_repo("/a", "/a", "a", 1).unwrap().id;
        save(&db, None, "Web", vec![a]).unwrap();
        db.delete_repo(a).unwrap();
        assert!(load(&db).unwrap().projects[0].repo_ids.is_empty());
    }

    #[test]
    fn the_view_survives_a_restart() {
        let db = Storage::open_in_memory().unwrap();
        assert_eq!(load(&db).unwrap().view, ProjectView::default());
        let view = ProjectView {
            current: Some("wsp_1".into()),
            last_active: HashMap::from([("wsp_1".into(), 7)]),
        };
        db.set_setting(KEY_VIEW, &view).unwrap();
        assert_eq!(load(&db).unwrap().view, view);
    }
}

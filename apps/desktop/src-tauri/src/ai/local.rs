//! Local model servers with an OpenAI-compatible API (Ollama, LM Studio): found on disk, checked
//! on their default port, and their downloaded models listed with their own command-line tool
//! (`ollama list`, `lms ls`), falling back to the server's `/v1/models`.

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;

use super::AiError;
use super::cli;
use super::ollama;
use crate::onboarding::{ProbeEnv, TargetOs, find_in};

const PROBE_TIMEOUT: Duration = Duration::from_secs(2);
const LIST_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum LocalServiceId {
    Ollama,
    Lmstudio,
}

impl LocalServiceId {
    pub fn base_url(self) -> &'static str {
        match self {
            Self::Ollama => "http://localhost:11434/v1",
            Self::Lmstudio => "http://localhost:1234/v1",
        }
    }
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LocalService {
    pub id: LocalServiceId,
    /// The program (or, for LM Studio, the app) was found.
    pub installed: bool,
    /// The server answers on its default port.
    pub running: bool,
    /// OpenAI-compatible address to fill in.
    pub base_url: String,
    pub models: Vec<String>,
    /// The command-line tool of the service, when found.
    pub cli_path: Option<String>,
}

fn home(env: &ProbeEnv) -> Option<PathBuf> {
    std::env::var_os(if env.os == TargetOs::Windows {
        "USERPROFILE"
    } else {
        "HOME"
    })
    .map(PathBuf::from)
}

/// `lms` (LM Studio puts it in `~/.lmstudio/bin`) and whether the app is there.
fn locate_lmstudio(env: &ProbeEnv) -> (Option<PathBuf>, bool) {
    let home = home(env);
    let lms = cli::locate("lms", env).or_else(|| {
        home.as_ref()
            .and_then(|h| find_in(&h.join(".lmstudio").join("bin"), "lms", env))
    });
    let mut apps: Vec<PathBuf> = Vec::new();
    match env.os {
        TargetOs::Windows => {
            if let Some(l) = &env.local_app_data {
                apps.push(l.join("Programs").join("LM Studio"));
                apps.push(l.join("Programs").join("LM-Studio"));
            }
            apps.extend(env.program_files.iter().map(|p| p.join("LM Studio")));
        }
        TargetOs::Macos => {
            apps.push(PathBuf::from("/Applications/LM Studio.app"));
            if let Some(h) = &home {
                apps.push(h.join("Applications").join("LM Studio.app"));
            }
        }
        TargetOs::Linux => {}
    }
    if let Some(h) = &home {
        apps.push(h.join(".lmstudio").join("models"));
    }
    let app = apps.iter().any(|a| a.is_dir());
    (lms, app)
}

/// First column of `ollama list` (header `NAME  ID  SIZE  MODIFIED`).
pub fn parse_ollama_list(out: &str) -> Vec<String> {
    out.lines()
        .skip_while(|l| !l.trim_start().to_ascii_uppercase().starts_with("NAME"))
        .skip(1)
        .filter_map(|l| l.split_whitespace().next())
        .filter(|n| ollama::valid_model_name(n))
        .map(str::to_owned)
        .collect()
}

/// `lms ls --json`: an array of models; embedding models are left out.
pub fn parse_lms_json(out: &str) -> Option<Vec<String>> {
    let start = out.find('[')?;
    let v: Value = serde_json::from_str(out[start..].trim()).ok()?;
    let models = v
        .as_array()?
        .iter()
        .filter(|m| m.get("type").and_then(Value::as_str) != Some("embedding"))
        .filter_map(|m| {
            ["modelKey", "id", "path"]
                .iter()
                .find_map(|k| m.get(*k).and_then(Value::as_str))
        })
        .map(str::to_owned)
        .collect();
    Some(models)
}

fn list_with(program: &Path, args: &[&str]) -> Option<String> {
    let args: Vec<String> = args.iter().map(|a| (*a).to_owned()).collect();
    match cli::run(program, &args, None, None, LIST_TIMEOUT, &|| false) {
        Ok((Some(0), out, _)) => Some(out),
        _ => None,
    }
}

/// `data[].id` of `GET {base}/models`, or `None` when nothing answers.
async fn http_models(http: &reqwest::Client, base: &str) -> Option<Vec<String>> {
    let resp = http
        .get(format!("{base}/models"))
        .timeout(PROBE_TIMEOUT)
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let v: Value = serde_json::from_slice(&resp.bytes().await.ok()?).ok()?;
    Some(
        v.get("data")
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .filter_map(|m| m.get("id").and_then(Value::as_str))
                    .map(str::to_owned)
                    .collect()
            })
            .unwrap_or_default(),
    )
}

fn tidy(mut models: Vec<String>) -> Vec<String> {
    models.sort();
    models.dedup();
    models.truncate(300);
    models
}

fn merge(
    id: LocalServiceId,
    installed: bool,
    cli_path: Option<PathBuf>,
    from_cli: Option<Vec<String>>,
    from_http: Option<Vec<String>>,
) -> LocalService {
    let running = from_http.is_some();
    let models = match (from_cli, from_http) {
        (Some(c), _) if !c.is_empty() => c,
        (_, Some(h)) => h,
        (c, None) => c.unwrap_or_default(),
    };
    LocalService {
        id,
        installed: installed || running,
        running,
        base_url: id.base_url().into(),
        models: tidy(models),
        cli_path: cli_path.map(|p| p.display().to_string()),
    }
}

pub async fn detect_all(http: &reqwest::Client) -> Vec<LocalService> {
    let found = tauri::async_runtime::spawn_blocking(|| {
        let env = ProbeEnv::current();
        let (ollama_cli, ollama_app) = ollama::locate(&env, &ollama::default_mac_apps());
        let (lms, lms_app) = locate_lmstudio(&env);
        let ollama_list = ollama_cli
            .as_deref()
            .and_then(|p| list_with(p, &["list"]))
            .map(|out| parse_ollama_list(&out));
        let lms_list = lms
            .as_deref()
            .and_then(|p| list_with(p, &["ls", "--json"]))
            .and_then(|out| parse_lms_json(&out));
        (
            (
                ollama_cli.clone(),
                ollama_cli.is_some() || ollama_app.is_some(),
                ollama_list,
            ),
            (lms.clone(), lms.is_some() || lms_app, lms_list),
        )
    });
    let (ollama_http, lms_http) = tokio::join!(
        http_models(http, LocalServiceId::Ollama.base_url()),
        http_models(http, LocalServiceId::Lmstudio.base_url()),
    );
    let ((o_cli, o_installed, o_list), (l_cli, l_installed, l_list)) = found
        .await
        .unwrap_or(((None, false, None), (None, false, None)));
    vec![
        merge(
            LocalServiceId::Ollama,
            o_installed,
            o_cli,
            o_list,
            ollama_http,
        ),
        merge(
            LocalServiceId::Lmstudio,
            l_installed,
            l_cli,
            l_list,
            lms_http,
        ),
    ]
}

/// Starts the local server in the background (`ollama serve`, `lms server start`).
pub fn start(id: LocalServiceId) -> Result<(), AiError> {
    let env = ProbeEnv::current();
    match id {
        LocalServiceId::Ollama => {
            let (cli, app) = ollama::locate(&env, &ollama::default_mac_apps());
            ollama::spawn_server(env.os, cli.as_deref(), app.as_deref())
        }
        LocalServiceId::Lmstudio => {
            let (lms, _) = locate_lmstudio(&env);
            let lms = lms.ok_or_else(|| {
                AiError::invalid(
                    "the lms command was not found: open LM Studio and start the server in its \
                     Developer tab",
                )
            })?;
            let args = vec!["server".to_owned(), "start".to_owned()];
            match cli::run(&lms, &args, None, None, Duration::from_secs(30), &|| false)? {
                (Some(0), _, _) => Ok(()),
                (_, out, err) => Err(AiError::Service {
                    message: nanomgg_logging::redact(format!("{err}\n{out}").trim()).into_owned(),
                    status: 0,
                }),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_ollama_list() {
        let out = "NAME                  ID              SIZE      MODIFIED\n\
                   qwen2.5-coder:1.5b    6d3abb8d2d53    986 MB    2 days ago\n\
                   llama3.2:latest       a80c4f17acd5    2.0 GB    3 weeks ago\n";
        assert_eq!(
            parse_ollama_list(out),
            vec!["qwen2.5-coder:1.5b", "llama3.2:latest"]
        );
        assert!(parse_ollama_list("Error: could not connect").is_empty());
    }

    #[test]
    fn reads_lms_json_and_skips_embeddings() {
        let out = r#"[{"type":"llm","modelKey":"qwen2.5-coder-7b-instruct"},
                     {"type":"embedding","modelKey":"nomic-embed-text-v1.5"},
                     {"type":"llm","path":"lmstudio-community/gemma-3-4b"}]"#;
        assert_eq!(
            parse_lms_json(out).unwrap(),
            vec!["qwen2.5-coder-7b-instruct", "lmstudio-community/gemma-3-4b"]
        );
        assert!(parse_lms_json("not json").is_none());
    }

    #[test]
    fn a_running_server_counts_as_installed() {
        let s = merge(
            LocalServiceId::Lmstudio,
            false,
            None,
            None,
            Some(vec!["b".into(), "a".into()]),
        );
        assert!(s.installed && s.running);
        assert_eq!(s.models, vec!["a", "b"]);
        assert_eq!(s.base_url, "http://localhost:1234/v1");
    }
}

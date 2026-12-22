import i18n from "i18next";
import { openRepository } from "@/features/repos/actions";
import { displayedTabs } from "@/features/shell/pinnedTabs";
import { commands, errorMessage, type Project } from "@/ipc";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";
import { homeView, inView, nextTab, projectsWith, validView, VIEW_ALL, VIEW_NONE } from "./model";
import { useProjects } from "./store";

/** How long "Project deleted" stays, with its Undo button. */
const UNDO_MS = 10_000;

const shownIds = () => displayedTabs(useWorkspace.getState().tabs).map((tab) => tab.id);

const fail = (e: unknown) =>
  useUi.getState().showNotice({ kind: "error", message: errorMessage(e) });

/** Selects the tab last used in the shown project when the active one is not part of it. */
function selectShownTab() {
  const { projects, view, lastActive } = useProjects.getState();
  const { activeId, setActive } = useWorkspace.getState();
  if (activeId !== null && inView(projects, view, activeId)) return;
  const shown = shownIds();
  const last = lastActive[view];
  const next = last !== undefined && shown.includes(last) ? last : (shown[0] ?? null);
  if (next !== activeId) setActive(next);
}

/** Shows the tabs of a project (or all of them, or those in no project). */
export function switchView(view: string) {
  useProjects.getState().setView(validView(useProjects.getState().projects, view));
  selectShownTab();
}

/** "No project" is only offered while such a tab is open; after the last one, show every tab. */
function leaveEmptyNone() {
  const { view, setView } = useProjects.getState();
  if (view !== VIEW_NONE || shownIds().length > 0) return;
  setView(VIEW_ALL);
  selectShownTab();
}

/** Runs a change of project members, then selects a neighbour if the active tab went away. */
async function keepSelection(change: () => Promise<unknown>) {
  const before = shownIds();
  await change();
  leaveEmptyNone();
  const { activeId, setActive } = useWorkspace.getState();
  const after = shownIds();
  if (activeId !== null && !after.includes(activeId)) setActive(nextTab(before, activeId, after));
  else if (activeId === null && after[0] !== undefined) setActive(after[0]);
}

/** Tab menu: puts the repository in the project, or takes it out. */
export async function toggleMember(project: Project, repoId: number, repoName: string) {
  const member = !project.repoIds.includes(repoId);
  const wasShown = shownIds().includes(repoId);
  try {
    await keepSelection(() => useProjects.getState().setMember(project.id, repoId, member));
  } catch (e) {
    fail(e);
    return;
  }
  // The tab is gone from the strip: say where it went.
  if (!wasShown || shownIds().includes(repoId)) return;
  const target = homeView(useProjects.getState().projects, repoId);
  useUi.getState().showNotice({
    kind: "success",
    message: i18n.t(member ? "projects.added" : "projects.removed", {
      repo: repoName,
      project: project.name,
    }),
    actions: [
      {
        label: i18n.t("projects.showTab"),
        run: () => {
          useProjects.getState().setView(target);
          useWorkspace.getState().setActive(repoId);
        },
      },
    ],
  });
}

/** Dialog: creates the project and shows it, or changes an existing one. Throws on failure. */
export async function saveProject(id: string | null, name: string, repoIds: number[]) {
  if (id !== null) {
    await keepSelection(() => useProjects.getState().save(id, name, repoIds));
    return;
  }
  const project = await useProjects.getState().save(null, name, repoIds);
  switchView(project.id);
}

/** Deletes the group (no tab closes) and offers to bring it back. */
export async function deleteProject(project: Project) {
  const wasShown = useProjects.getState().view === project.id;
  try {
    await useProjects.getState().remove(project.id);
  } catch (e) {
    fail(e);
    return;
  }
  selectShownTab();
  useUi.getState().showNotice({
    kind: "success",
    message: i18n.t("projects.deleted", { project: project.name }),
    hint: i18n.t("projects.deletedHint"),
    durationMs: UNDO_MS,
    actions: [
      {
        label: i18n.t("projects.undo"),
        run: () => {
          useProjects
            .getState()
            .save(project.id, project.name, project.repoIds)
            .then(() => {
              if (wasShown) switchView(project.id);
            }, fail);
        },
      },
    ],
  });
}

/** Opens the closed repositories of the project, then returns to the tab used before. */
export async function openClosedRepos(project: Project) {
  const back = useWorkspace.getState().activeId ?? useProjects.getState().lastActive[project.id];
  try {
    const open = new Set(useWorkspace.getState().tabs.map((tab) => tab.id));
    const repos = await commands.projectRepos(project.id);
    for (const r of repos) if (r.exists && !open.has(r.id)) await openRepository(r.path);
    const { tabs, setActive } = useWorkspace.getState();
    if (tabs.some((tab) => tab.id === back)) setActive(back!);
  } catch (e) {
    fail(e);
  }
}

/**
 * Keeps the strip and the open tabs in step, wherever a tab is opened or selected from:
 *
 * - at start, the project shown last comes back with its tab;
 * - a repository opened while a project is shown joins it, unless it already has a project;
 * - selecting a tab of another project (search, palette, "All repositories") shows that project.
 */
export function startProjectSync(): () => void {
  return useWorkspace.subscribe((next, prev) => {
    const store = useProjects.getState();
    if (!next.loaded || !store.loaded) return;
    if (!prev.loaded) {
      leaveEmptyNone();
      selectShownTab();
      return;
    }
    if (next.tabs !== prev.tabs && store.projects.some((p) => p.id === store.view)) {
      const before = new Set(prev.tabs.map((tab) => tab.id));
      for (const { id } of next.tabs) {
        if (!before.has(id) && projectsWith(store.projects, id).length === 0) {
          store.setMember(store.view, id, true).catch(fail);
        }
      }
    }
    const id = next.activeId;
    if (id !== null && id !== prev.activeId) {
      const { projects, view, setView, remember } = useProjects.getState();
      if (!inView(projects, view, id)) setView(homeView(projects, id));
      remember(id);
    }
    if (next.tabs !== prev.tabs) leaveEmptyNone();
  });
}

/**
 * Dev-only fake projects and tab badges of the web mock. `&projects` starts with two projects
 * and twelve open repositories, `&projects=empty` with one project whose tabs are closed.
 */
import type { Project, ProjectsState, RecentRepo, RepoPending, WorkspaceState } from "@/ipc";

type Handler = (args: Record<string, unknown>) => unknown;

const MORE = [
  "game-client",
  "game-server",
  "level-editor",
  "shared-ui",
  "web-store",
  "web-admin",
  "payment-gateway",
  "docs-site",
  "dotfiles",
];

/** Changes, ahead, behind, conflicts of the first tabs; the rest is up to date. */
const WORK: Record<number, [number, number, number, number]> = {
  1: [4, 1, 0, 0],
  2: [12, 0, 5, 0],
  4: [3, 2, 7, 0],
  6: [128, 0, 0, 2],
  8: [0, 3, 0, 0],
  9: [0, 0, 1, 0],
};

export function projectHandlers(
  params: URLSearchParams,
  workspace: WorkspaceState,
): Record<string, Handler> {
  const many = params.has("projects");
  if (many) {
    MORE.forEach((name, i) =>
      workspace.tabs.push({ id: 4 + i, path: `D:/Work/${name}`, name, missing: false }),
    );
  }
  const all = [...workspace.tabs];
  const state: ProjectsState = {
    projects: many
      ? [
          { id: "wsp_game", name: "Space Miner", repoIds: [2, 4, 5, 6, 7] },
          { id: "wsp_web", name: "Web shop", repoIds: [1, 7, 8, 9, 10] },
        ]
      : [],
    view: { current: many ? "wsp_game" : null, lastActive: { wsp_web: 8 } },
  };
  if (params.get("projects") === "empty") {
    workspace.tabs = workspace.tabs.filter((t) => !state.projects[0]?.repoIds.includes(t.id));
  }
  let created = 0;
  const snapshot = () => ({ tabs: [...workspace.tabs], activeId: workspace.activeId });
  const find = (id: unknown) => state.projects.find((p) => p.id === id);

  return {
    projects_state: () => structuredClone(state),
    projects_set_view: () => null,
    project_save: (a) => {
      const project: Project = {
        id: (a.id as string | null) ?? `wsp_new${(created += 1)}`,
        name: a.name as string,
        repoIds: a.repoIds as number[],
      };
      state.projects = [...state.projects.filter((p) => p.id !== project.id), project];
      return project;
    },
    project_set_member: (a) => {
      const project = find(a.projectId);
      if (!project) return null;
      project.repoIds = project.repoIds.filter((id) => id !== a.repoId);
      if (a.member) project.repoIds.push(a.repoId as number);
      return null;
    },
    project_delete: (a) => {
      state.projects = state.projects.filter((p) => p.id !== a.id);
      return null;
    },
    project_repos: (a) =>
      all
        .filter((t) => find(a.id)?.repoIds.includes(t.id))
        .map((t): RecentRepo => ({ ...t, lastOpenedAt: 0, exists: t.id !== 7 })),
    repo_pending: (a): RepoPending => {
      const [changes, ahead, behind, conflicts] = WORK[a.repoId as number] ?? [0, 0, 0, 0];
      return { repoId: a.repoId as number, changes, ahead, behind, conflicts };
    },
    repo_open: (a) => {
      const tab = all.find((t) => t.path === a.path);
      if (!tab) return null;
      if (!workspace.tabs.includes(tab)) workspace.tabs.push(tab);
      workspace.activeId = tab.id;
      return tab;
    },
    repo_close: (a) => {
      workspace.tabs = workspace.tabs.filter((t) => t.id !== a.id);
      if (workspace.activeId === a.id) workspace.activeId = workspace.tabs[0]?.id ?? null;
      return snapshot();
    },
  };
}

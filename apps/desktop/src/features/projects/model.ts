/** Projects group repositories; the tab strip shows the tabs of one project at a time. */
import type { Project, RepoTab } from "@/ipc";

/** Shown instead of one project: every open tab. */
export const VIEW_ALL = "all";
/** The tabs that are in no project. */
export const VIEW_NONE = "none";

export const projectsWith = (projects: readonly Project[], repoId: number): Project[] =>
  projects.filter((p) => p.repoIds.includes(repoId));

export function inView(projects: readonly Project[], view: string, repoId: number): boolean {
  if (view === VIEW_NONE) return projectsWith(projects, repoId).length === 0;
  const project = projects.find((p) => p.id === view);
  return project ? project.repoIds.includes(repoId) : true;
}

export function tabsInView<T extends Pick<RepoTab, "id">>(
  tabs: readonly T[],
  projects: readonly Project[],
  view: string,
): T[] {
  return tabs.filter((tab) => inView(projects, view, tab.id));
}

/** The view to switch to so that this repository's tab is visible. */
export function homeView(projects: readonly Project[], repoId: number): string {
  if (projects.length === 0) return VIEW_ALL;
  return projectsWith(projects, repoId)[0]?.id ?? VIEW_NONE;
}

/** A saved view, or "all" when its project is gone. */
export function validView(projects: readonly Project[], view: string | null): string {
  if (view === VIEW_NONE) return projects.length > 0 ? VIEW_NONE : VIEW_ALL;
  return projects.some((p) => p.id === view) ? view! : VIEW_ALL;
}

const cleanName = (name: string) => name.trim().replace(/\s+/g, " ");
const nameKey = (name: string) => cleanName(name).toLocaleLowerCase();

export const MAX_PROJECT_NAME = 60;

/** Why a project cannot have this name; `null` when it can. */
export function nameProblem(
  name: string,
  projects: readonly Project[],
  selfId?: string,
): "empty" | "taken" | null {
  if (!cleanName(name)) return "empty";
  return projects.some((p) => p.id !== selfId && nameKey(p.name) === nameKey(name))
    ? "taken"
    : null;
}

export const sortProjects = (projects: readonly Project[]): Project[] =>
  [...projects].sort((a, b) => a.name.localeCompare(b.name));

/**
 * The tab to select when the active one leaves the strip: the closest one after it that is
 * still shown, else the closest one before it, else `null`.
 */
export function nextTab(
  before: readonly number[],
  active: number,
  after: readonly number[],
): number | null {
  const at = before.indexOf(active);
  const left = new Set(after);
  left.delete(active);
  const next =
    before.slice(at + 1).find((id) => left.has(id)) ??
    before
      .slice(0, Math.max(at, 0))
      .reverse()
      .find((id) => left.has(id));
  return next ?? after.find((id) => id !== active) ?? null;
}

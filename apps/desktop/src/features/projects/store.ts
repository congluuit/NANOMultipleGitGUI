import { create } from "zustand";
import { isTauri } from "@tauri-apps/api/core";
import { commands, errorMessage, type Project } from "@/ipc";
import { sortProjects, tabsInView, validView, VIEW_ALL } from "./model";

/** Project dialog: a new project (maybe with repositories ticked) or an existing one. */
export interface ProjectDialogRequest {
  id: string | null;
  repoIds: number[];
}

interface ProjectsState {
  projects: Project[];
  /** `VIEW_ALL`, `VIEW_NONE` or a project id. */
  view: string;
  /** Tab last used in each project. */
  lastActive: Record<string, number>;
  /** The saved projects were read; nothing is changed or saved before that. */
  loaded: boolean;
  dialog: ProjectDialogRequest | null;
  load: () => Promise<void>;
  setView: (view: string) => void;
  /** Remembers the tab to come back to in the project shown now. */
  remember: (repoId: number) => void;
  save: (id: string | null, name: string, repoIds: number[]) => Promise<Project>;
  setMember: (projectId: string, repoId: number, member: boolean) => Promise<void>;
  remove: (id: string) => Promise<void>;
  /** A repository removed from the app (the backend took it out of its projects too). */
  dropRepo: (repoId: number) => void;
  openDialog: (request: ProjectDialogRequest) => void;
  closeDialog: () => void;
}

export const useProjects = create<ProjectsState>()((set, get) => {
  const saveView = () => {
    const { loaded, view, lastActive } = get();
    if (!isTauri() || !loaded) return;
    commands
      .projectsSetView({ current: view, lastActive })
      .catch((e: unknown) => console.error("Failed to save the project view:", errorMessage(e)));
  };
  const setMembers = (projectId: string, change: (ids: number[]) => number[]) =>
    set((s) => ({
      projects: s.projects.map((p) =>
        p.id === projectId ? { ...p, repoIds: change(p.repoIds) } : p,
      ),
    }));

  return {
    projects: [],
    view: VIEW_ALL,
    lastActive: {},
    loaded: false,
    dialog: null,
    load: async () => {
      if (!isTauri()) return;
      try {
        const state = await commands.projectsState();
        const projects = sortProjects(state.projects);
        set({
          projects,
          view: validView(projects, state.view.current),
          lastActive: state.view.lastActive ?? {},
          loaded: true,
        });
      } catch (e) {
        // `loaded` stays false: every tab is shown and the saved choice is not overwritten.
        console.error("Failed to load projects:", errorMessage(e));
      }
    },
    setView: (view) => {
      if (view === get().view) return;
      set({ view });
      saveView();
    },
    remember: (repoId) => {
      const { projects, view, lastActive } = get();
      if (!projects.some((p) => p.id === view) || lastActive[view] === repoId) return;
      set({ lastActive: { ...lastActive, [view]: repoId } });
      saveView();
    },
    save: async (id, name, repoIds) => {
      const saved = await commands.projectSave(id, name, repoIds);
      set((s) => ({
        projects: sortProjects([...s.projects.filter((p) => p.id !== saved.id), saved]),
      }));
      return saved;
    },
    setMember: async (projectId, repoId, member) => {
      const without = (ids: number[]) => ids.filter((x) => x !== repoId);
      setMembers(projectId, (ids) => (member ? [...without(ids), repoId] : without(ids)));
      try {
        await commands.projectSetMember(projectId, repoId, member);
      } catch (e) {
        setMembers(projectId, (ids) => (member ? without(ids) : [...without(ids), repoId]));
        throw e;
      }
    },
    remove: async (id) => {
      await commands.projectDelete(id);
      set((s) => {
        const projects = s.projects.filter((p) => p.id !== id);
        const { [id]: _gone, ...lastActive } = s.lastActive;
        return { projects, lastActive, view: validView(projects, s.view) };
      });
      saveView();
    },
    dropRepo: (repoId) =>
      set((s) => ({
        projects: s.projects.map((p) =>
          p.repoIds.includes(repoId)
            ? { ...p, repoIds: p.repoIds.filter((id) => id !== repoId) }
            : p,
        ),
      })),
    openDialog: (dialog) => set({ dialog }),
    closeDialog: () => set({ dialog: null }),
  };
});

/** The open tabs the strip shows now. */
export function shownTabs<T extends { id: number }>(tabs: readonly T[]): T[] {
  const { projects, view } = useProjects.getState();
  return tabsInView(tabs, projects, view);
}

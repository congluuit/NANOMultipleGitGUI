import { create } from "zustand";
import { isTauri } from "@tauri-apps/api/core";
import { commands, type RepoTab, type WorkspaceState } from "@/ipc";

/** How many closed tabs "Reopen closed tab" remembers (this session only). */
export const RECENTLY_CLOSED_LIMIT = 20;

interface WorkspaceStore {
  tabs: RepoTab[];
  activeId: number | null;
  loaded: boolean;
  /** Tabs closed in this session, newest first (gone again once reopened or forgotten). */
  recentlyClosed: RepoTab[];
  load: () => Promise<void>;
  open: (path: string) => Promise<RepoTab>;
  init: (path: string, initialBranch: string) => Promise<RepoTab>;
  /** Closes a tab; when it is the active one, `next` is selected (backend's pick if left out). */
  close: (id: number, next?: number | null) => Promise<void>;
  forget: (id: number, next?: number | null) => Promise<void>;
  /** `null`: no tab selected, while the project shown has none open. */
  setActive: (id: number | null) => void;
  /**
   * New order of some or all tabs (drag and drop); saved by the backend. Tabs left out (of
   * other projects) keep their place.
   */
  reorder: (ids: number[]) => Promise<void>;
}

function upsertTab(tabs: RepoTab[], tab: RepoTab): RepoTab[] {
  return tabs.some((t) => t.id === tab.id)
    ? tabs.map((t) => (t.id === tab.id ? tab : t))
    : [...tabs, tab];
}

/** `all` with the listed ids put in the order of `ids`, in the places they already had. */
export function mergeOrder(all: readonly number[], ids: readonly number[]): number[] {
  const wanted = ids.filter((id) => all.includes(id));
  const moving = new Set(wanted);
  let next = 0;
  return all.map((id) => (moving.has(id) ? wanted[next++]! : id));
}

const without = (tabs: RepoTab[], id: number) => tabs.filter((t) => t.id !== id);

export const useWorkspace = create<WorkspaceStore>()((set, get) => {
  const apply = (state: WorkspaceState) => set({ tabs: state.tabs, activeId: state.activeId });
  /** After `id` left the tabs: another active tab stays, whatever the backend would pick. */
  const applyWithout = (state: WorkspaceState, id: number, next?: number | null) => {
    const { activeId } = get();
    const picked = next === undefined ? state.activeId : next;
    set({ tabs: state.tabs, activeId: activeId === id ? picked : activeId });
    const now = get().activeId;
    if (isTauri() && now !== null && now !== state.activeId) {
      commands.workspaceSetActive(now).catch((e: unknown) => console.error(e));
    }
  };
  return {
    tabs: [],
    activeId: null,
    loaded: false,
    recentlyClosed: [],
    load: async () => {
      if (!isTauri()) {
        set({ loaded: true });
        return;
      }
      try {
        apply(await commands.workspaceState());
      } finally {
        set({ loaded: true });
      }
    },
    open: async (path) => {
      const tab = await commands.repoOpen(path);
      set((s) => ({
        tabs: upsertTab(s.tabs, tab),
        activeId: tab.id,
        recentlyClosed: without(s.recentlyClosed, tab.id),
      }));
      return tab;
    },
    init: async (path, initialBranch) => {
      const tab = await commands.repoInit(path, initialBranch);
      set((s) => ({
        tabs: upsertTab(s.tabs, tab),
        activeId: tab.id,
        recentlyClosed: without(s.recentlyClosed, tab.id),
      }));
      return tab;
    },
    close: async (id, next) => {
      const closed = get().tabs.find((t) => t.id === id);
      applyWithout(await commands.repoClose(id), id, next);
      if (closed) {
        set((s) => ({
          recentlyClosed: [closed, ...without(s.recentlyClosed, id)].slice(
            0,
            RECENTLY_CLOSED_LIMIT,
          ),
        }));
      }
    },
    forget: async (id, next) => {
      applyWithout(await commands.recentRemove(id), id, next);
      set((s) => ({ recentlyClosed: without(s.recentlyClosed, id) }));
    },
    reorder: async (ids) => {
      const byId = new Map(get().tabs.map((t) => [t.id, t]));
      const order = mergeOrder([...byId.keys()], ids);
      // Optimistic: the strip moves at once, the backend answer then confirms it.
      set({ tabs: order.flatMap((id) => byId.get(id) ?? []) });
      if (!isTauri()) return;
      const state = await commands.workspaceReorder(order);
      // The dev mock backend answers unknown commands with `null`.
      if (state) set({ tabs: state.tabs });
    },
    setActive: (id) => {
      set({ activeId: id });
      if (isTauri() && id !== null) {
        commands.workspaceSetActive(id).catch((e: unknown) => console.error(e));
      }
    },
  };
});

export const useActiveRepo = () =>
  useWorkspace((s) => s.tabs.find((t) => t.id === s.activeId) ?? null);

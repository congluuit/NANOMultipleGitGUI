import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "@/i18n";
import { commands, type Project, type RepoTab } from "@/ipc";
import { closeRepository } from "@/features/repos/actions";
import { usePinnedTabs } from "@/features/shell/pinnedTabs";
import { useUi } from "@/stores/ui";
import { mergeOrder, useWorkspace } from "@/stores/workspace";
import {
  deleteProject,
  openClosedRepos,
  saveProject,
  startProjectSync,
  switchView,
  toggleMember,
} from "./actions";
import {
  homeView,
  nameProblem,
  nextTab,
  tabsInView,
  validView,
  VIEW_ALL,
  VIEW_NONE,
} from "./model";
import { shownTabs, useProjects } from "./store";

vi.mock("@/ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/ipc")>();
  return {
    ...actual,
    commands: {
      ...actual.commands,
      projectSave: vi.fn(async (id: string | null, name: string, repoIds: number[]) => ({
        id: id ?? "new",
        name,
        repoIds,
      })),
      projectSetMember: vi.fn(async () => null),
      projectDelete: vi.fn(async () => null),
      projectRepos: vi.fn(),
      repoOpen: vi.fn(),
      repoClose: vi.fn(),
    },
  };
});

const tab = (id: number): RepoTab => ({ id, name: `r${id}`, path: `D:/r${id}`, missing: false });
const project = (id: string, ...repoIds: number[]): Project => ({ id, name: id, repoIds });
const game = project("game", 1, 2);
const web = project("web", 2, 3);

const active = () => useWorkspace.getState().activeId;
const view = () => useProjects.getState().view;
const shown = () => shownTabs(useWorkspace.getState().tabs).map((t) => t.id);

let stop: () => void;

/** Tabs 1 to 4: 1 and 2 in "game", 2 and 3 in "web", 4 in no project. */
function start(current: string, activeId: number | null) {
  useProjects.setState({
    projects: [game, web],
    view: current,
    lastActive: {},
    loaded: true,
    dialog: null,
  });
  useWorkspace.setState({
    tabs: [1, 2, 3, 4].map(tab),
    activeId,
    loaded: true,
    recentlyClosed: [],
  });
  stop = startProjectSync();
}

beforeEach(() => {
  initI18n("en");
  vi.clearAllMocks();
  usePinnedTabs.setState({ pinned: [] });
  useUi.setState({ notice: null });
  vi.mocked(commands.repoClose).mockImplementation(async (id) => ({
    tabs: useWorkspace.getState().tabs.filter((t) => t.id !== id),
    activeId: 4,
  }));
});

afterEach(() => {
  stop?.();
  useProjects.setState({ projects: [], view: VIEW_ALL, lastActive: {}, loaded: false });
});

describe("model", () => {
  it("shows the tabs of a project, of none, or all", () => {
    const ids = (v: string) => tabsInView([1, 2, 3, 4].map(tab), [game, web], v).map((t) => t.id);
    expect(ids("game")).toEqual([1, 2]);
    expect(ids(VIEW_NONE)).toEqual([4]);
    expect(ids(VIEW_ALL)).toEqual([1, 2, 3, 4]);
  });

  it("falls back to all tabs when the saved project is gone", () => {
    expect(validView([game], "web")).toBe(VIEW_ALL);
    expect(validView([game], null)).toBe(VIEW_ALL);
    expect(validView([], VIEW_NONE)).toBe(VIEW_ALL);
    expect(homeView([game, web], 4)).toBe(VIEW_NONE);
  });

  it("refuses an empty or taken name, ignoring case and spaces", () => {
    expect(nameProblem("  ", [game])).toBe("empty");
    expect(nameProblem(" GAME ", [game])).toBe("taken");
    expect(nameProblem("Game", [game], "game")).toBeNull();
  });

  it("picks the next tab, then the previous one", () => {
    expect(nextTab([1, 2, 3], 2, [1, 3])).toBe(3);
    expect(nextTab([1, 2, 3], 3, [1, 2])).toBe(2);
    expect(nextTab([1], 1, [])).toBeNull();
  });

  it("reorders the shown tabs without moving the hidden ones", () => {
    expect(mergeOrder([1, 2, 3, 4], [3, 1])).toEqual([3, 2, 1, 4]);
  });
});

describe("switching", () => {
  it("comes back to the tab last used in each project", () => {
    start("game", 1);
    useWorkspace.getState().setActive(2);
    useWorkspace.getState().setActive(1);
    switchView("web");
    expect([active(), shown()]).toEqual([2, [2, 3]]);
    useWorkspace.getState().setActive(3);
    switchView("game");
    expect(active()).toBe(1);
    switchView("web");
    expect(active()).toBe(3);
  });

  it("selects no tab in a project without an open one", () => {
    start("game", 1);
    useProjects.setState({ projects: [game, project("empty", 9)] });
    switchView("empty");
    expect(active()).toBeNull();
  });

  it("follows a tab of another project selected from elsewhere", () => {
    start("game", 1);
    useWorkspace.getState().setActive(3);
    expect(view()).toBe("web");
    useWorkspace.getState().setActive(4);
    expect(view()).toBe(VIEW_NONE);
  });

  it("brings back the project shown last at start", () => {
    useProjects.setState({
      projects: [game, web],
      view: "web",
      lastActive: { web: 3 },
      loaded: true,
    });
    useWorkspace.setState({ tabs: [], activeId: null, loaded: false });
    stop = startProjectSync();
    useWorkspace.setState({ tabs: [1, 2, 3].map(tab), activeId: 1 });
    useWorkspace.setState({ loaded: true });
    expect([view(), active()]).toEqual(["web", 3]);
  });
});

describe("members", () => {
  it("adds a repository opened in a project, unless it already has one", async () => {
    start("game", 1);
    vi.mocked(commands.repoOpen).mockResolvedValueOnce(tab(5));
    await useWorkspace.getState().open("D:/r5");
    expect(commands.projectSetMember).toHaveBeenCalledExactlyOnceWith("game", 5, true);
    expect([view(), active()]).toEqual(["game", 5]);

    useWorkspace.setState({ tabs: [1, 2, 4].map(tab), activeId: 1 });
    vi.mocked(commands.repoOpen).mockResolvedValueOnce(tab(3));
    await useWorkspace.getState().open("D:/r3");
    expect(commands.projectSetMember).toHaveBeenCalledTimes(1);
    expect(view()).toBe("web");
  });

  it("stays in the project when the active tab is taken out, and says where it went", async () => {
    start("game", 1);
    await toggleMember(game, 1, "r1");
    expect([view(), active(), shown()]).toEqual(["game", 2, [2]]);
    const notice = useUi.getState().notice;
    expect(notice?.message).toBe("r1 is no longer in game.");
    notice?.actions?.[0]?.run();
    expect([view(), active()]).toEqual([VIEW_NONE, 1]);
  });

  it("puts the member back when saving fails", async () => {
    start("game", 1);
    vi.mocked(commands.projectSetMember).mockRejectedValueOnce(new Error("locked"));
    await toggleMember(game, 1, "r1");
    expect(shown()).toEqual([1, 2]);
    expect(useUi.getState().notice?.kind).toBe("error");
  });

  it("shows a new project at once", async () => {
    start(VIEW_ALL, 1);
    await saveProject(null, "Fresh", [3, 4]);
    expect([view(), active()]).toEqual(["new", 3]);
  });

  it("deletes a project without closing tabs, and undoes it with the same id", async () => {
    start("game", 1);
    await deleteProject(game);
    expect([view(), shown()]).toEqual([VIEW_ALL, [1, 2, 3, 4]]);
    useUi.getState().notice?.actions?.[0]?.run();
    await vi.waitFor(() => expect(view()).toBe("game"));
    expect(commands.projectSave).toHaveBeenCalledWith("game", "game", [1, 2]);
  });
});

describe("closing and reopening", () => {
  it("closing the active tab stays in the project, down to its last tab", async () => {
    start("game", 1);
    await closeRepository(1);
    expect([view(), active()]).toEqual(["game", 2]);
    await closeRepository(2);
    expect([view(), active()]).toEqual(["game", null]);
  });

  it("closing the last tab without a project shows every tab", async () => {
    start(VIEW_NONE, 4);
    await closeRepository(4);
    expect([view(), active()]).toEqual([VIEW_ALL, 1]);
  });

  it("opens the closed repositories and returns to the tab in use", async () => {
    start("game", 1);
    useWorkspace.setState({ tabs: [1, 3].map(tab), activeId: 1 });
    const recent = (id: number, exists: boolean) => ({ ...tab(id), lastOpenedAt: 0, exists });
    vi.mocked(commands.projectRepos).mockResolvedValueOnce([
      recent(1, true),
      recent(2, true),
      recent(8, false),
    ]);
    vi.mocked(commands.repoOpen).mockResolvedValueOnce(tab(2));
    await openClosedRepos(game);
    expect(commands.repoOpen).toHaveBeenCalledExactlyOnceWith("D:/r2");
    expect([shown(), active()]).toEqual([[1, 2], 1]);
  });
});

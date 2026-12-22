import { useEffect } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { create } from "zustand";
import { displayedTabs } from "@/features/shell/pinnedTabs";
import { commands, type RepoRefs, type RepoTab } from "@/ipc";
import { useWorkspace } from "@/stores/workspace";
import { selectRepoRunning, useTransferQueue } from "@/features/transfers/store";
import { invalidateRepo } from "@/features/worktree/queries";
import { backgroundFetchSummary, refsBeforeFetch } from "./fetchChanges";
import { newOpId } from "./plan";

/** Background fetch period while the repository is open. */
export const AUTO_FETCH_INTERVAL_MS = 5 * 60_000;
/** Returning to the window fetches again when the last fetch is older than this. */
const STALE_AFTER_MS = 2 * 60_000;
const FIRST_FETCH_DELAY_MS = 4_000;

interface LastFetchState {
  /** Unix ms of the last fetch (manual or background) by repository id. */
  at: Record<number, number>;
  mark: (repoId: number) => void;
}

export const useLastFetch = create<LastFetchState>((set) => ({
  at: {},
  mark: (repoId) => set((s) => ({ at: { ...s.at, [repoId]: Date.now() } })),
}));

/** The other open repositories: one is looked at per tick, each at most once per period. */
export const OTHERS_TICK_MS = 20_000;
export const OTHERS_STALE_MS = 15 * 60_000;

const canFetchNow = (repoId: number) =>
  !document.hidden && !selectRepoRunning(useTransferQueue.getState(), repoId);

/**
 * Fetches the remotes that need no question: bound to an account with a stored token. Their
 * credentials come from the app's helper, so this can never pop up a password prompt.
 * Returns whether there was any; `before` runs just ahead of the first one.
 */
async function fetchKnownRemotes(
  repoId: number,
  stopped: () => boolean,
  before?: () => Promise<void>,
): Promise<boolean> {
  const remotes = (await commands.hostedRemoteList(repoId)).filter(
    (r) => r.accountId !== null && r.hasToken,
  );
  if (remotes.length === 0) return false;
  await before?.();
  for (const r of remotes) {
    if (stopped()) return false;
    await commands.remoteFetch(repoId, newOpId("autofetch"), r.remote, false, true, null);
  }
  return true;
}

/** The background repository fetched longest ago, if any is due. Tabs come in strip order. */
export function nextToFetch(
  tabs: readonly Pick<RepoTab, "id" | "missing">[],
  activeId: number | null,
  fetchedAt: Readonly<Record<number, number>>,
  now: number,
): number | null {
  let best: number | null = null;
  for (const { id, missing } of tabs) {
    const at = fetchedAt[id] ?? 0;
    if (missing || id === activeId || now - at < OTHERS_STALE_MS) continue;
    if (best === null || at < (fetchedAt[best] ?? 0)) best = id;
  }
  return best;
}

/**
 * Keeps the "commits to pull" badge of the tabs in the background true: without a fetch, git
 * does not know about new commits on the server. Quiet and one repository at a time; the tabs
 * of the project shown go first. The open repository has its own rhythm (`useAutoFetch`).
 */
export function useBackgroundFetch() {
  useEffect(() => {
    if (!isTauri()) return;
    let stopped = false;
    let busy = false;
    const tick = async () => {
      if (busy || document.hidden) return;
      const { tabs, activeId } = useWorkspace.getState();
      const { at, mark } = useLastFetch.getState();
      const shown = displayedTabs(tabs);
      const order = [...shown, ...tabs.filter((tab) => !shown.includes(tab))];
      const repoId = nextToFetch(order, activeId, at, Date.now());
      if (repoId === null || !canFetchNow(repoId)) return;
      busy = true;
      mark(repoId);
      try {
        if (await fetchKnownRemotes(repoId, () => stopped)) invalidateRepo(repoId);
      } catch (e) {
        console.debug("background fetch skipped", e);
      } finally {
        busy = false;
      }
    };
    const timer = window.setInterval(() => void tick(), OTHERS_TICK_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, []);
}

/**
 * Keeps ahead / behind counts current so "pull before you push" is visible: fetches the
 * remotes of the open repository on open, every few minutes and when the window regains focus.
 *
 * Quiet: no queue item; a failure simply leaves the counts as they were. When it brought
 * something new, a short summary says so (unless another message is on screen).
 */
export function useAutoFetch(repoId: number) {
  useEffect(() => {
    if (!isTauri()) return;
    let stopped = false;
    const run = async () => {
      if (stopped || !canFetchNow(repoId)) return;
      const last = useLastFetch.getState().at[repoId] ?? 0;
      if (Date.now() - last < STALE_AFTER_MS) return;
      useLastFetch.getState().mark(repoId);
      try {
        let before: RepoRefs | null = null;
        const fetched = await fetchKnownRemotes(
          repoId,
          () => stopped,
          async () => {
            before = await refsBeforeFetch(repoId);
          },
        );
        if (!fetched) return;
        invalidateRepo(repoId);
        // Tell what the fetch brought (new commits to pull, new or deleted branches).
        await backgroundFetchSummary(repoId, before, () => {
          void import("@/features/command-palette/actions").then((m) => m.pull(repoId, "merge"));
        });
      } catch (e) {
        console.debug("background fetch skipped", e);
      }
    };
    const first = window.setTimeout(() => void run(), FIRST_FETCH_DELAY_MS);
    const timer = window.setInterval(() => void run(), AUTO_FETCH_INTERVAL_MS);
    const onFocus = () => void run();
    window.addEventListener("focus", onFocus);
    return () => {
      stopped = true;
      window.clearTimeout(first);
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [repoId]);
}

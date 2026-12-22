import { useQueries, useQuery } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { commands, type RepoPending, type RepoTab } from "@/ipc";
import { queryClient } from "@/lib/queryClient";
import { isQuiet } from "@/stores/quietRepos";

/** Each read is a `git status`: with many tabs open, only a few run at the same time. */
const PARALLEL = 3;
/** File events arrive in bursts (a build, a checkout): one read per repository per second. */
const REFRESH_DELAY_MS = 1000;

export const pendingKey = (repoId: number) => ["pending", repoId] as const;

let running = 0;
const waiting: (() => void)[] = [];

async function limited<T>(call: () => Promise<T>): Promise<T> {
  if (running >= PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve));
  else running += 1;
  try {
    return await call();
  } finally {
    // The slot goes straight to the next one in line, if any.
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
}

const pendingQuery = (tab: Pick<RepoTab, "id" | "missing">) => ({
  queryKey: pendingKey(tab.id),
  queryFn: () => limited(() => commands.repoPending(tab.id)),
  enabled: isTauri() && !tab.missing,
  // Refreshed by `refreshPending` when something changes on disk.
  staleTime: Infinity,
  retry: false,
});

export const usePending = (tab: Pick<RepoTab, "id" | "missing">): RepoPending | null =>
  useQuery(pendingQuery(tab)).data ?? null;

/** Pending work of several tabs, by repository id. */
export function usePendingMap(tabs: readonly RepoTab[]): Map<number, RepoPending> {
  const results = useQueries({ queries: tabs.map(pendingQuery) });
  const out = new Map<number, RepoPending>();
  results.forEach((r) => {
    if (r.data) out.set(r.data.repoId, r.data);
  });
  return out;
}

const timers = new Set<number>();

/**
 * Re-reads the badges of a repository shortly after a change. Waits while a read is still
 * running (a slow repository is then read back to back at most) or a batch is under way.
 */
export function refreshPending(repoId: number) {
  if (timers.has(repoId)) return;
  timers.add(repoId);
  setTimeout(() => {
    timers.delete(repoId);
    const queryKey = pendingKey(repoId);
    if (!queryClient.getQueryState(queryKey)) return;
    if (isQuiet(repoId) || queryClient.isFetching({ queryKey }) > 0) refreshPending(repoId);
    else void queryClient.invalidateQueries({ queryKey });
  }, REFRESH_DELAY_MS);
}

/** A closed tab is no longer watched, so what was read is out of date when it reopens. */
export const forgetPending = (repoId: number) =>
  queryClient.removeQueries({ queryKey: pendingKey(repoId) });

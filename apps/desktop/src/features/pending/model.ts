/** Work waiting in a repository (files to commit, commits to push or pull), for tab badges. */
import type { TFunction } from "i18next";
import type { RepoPending } from "@/ipc";

export type PendingCounts = Omit<RepoPending, "repoId">;

const NONE: PendingCounts = { changes: 0, conflicts: 0, ahead: 0, behind: 0 };

export const hasPending = (p: PendingCounts | null | undefined): p is PendingCounts =>
  !!p && p.changes + p.conflicts + p.ahead + p.behind > 0;

export function sumPending(all: readonly (PendingCounts | null | undefined)[]): PendingCounts {
  return all.reduce<PendingCounts>(
    (sum, p) =>
      p
        ? {
            changes: sum.changes + p.changes,
            conflicts: sum.conflicts + p.conflicts,
            ahead: sum.ahead + p.ahead,
            behind: sum.behind + p.behind,
          }
        : sum,
    NONE,
  );
}

/** "3 files to commit, 1 commit to push": the badges in words (tooltip, screen readers). */
export function pendingText(t: TFunction, p: PendingCounts): string {
  const parts: string[] = [];
  if (p.conflicts > 0) parts.push(t("pending.conflicts", { count: p.conflicts }));
  if (p.changes > 0) parts.push(t("pending.changes", { count: p.changes }));
  if (p.behind > 0) parts.push(t("pending.behind", { count: p.behind }));
  if (p.ahead > 0) parts.push(t("pending.ahead", { count: p.ahead }));
  return parts.join(", ");
}

/** Counts above this are cut to "99+" so a badge never pushes the repository name away. */
export const badgeNumber = (n: number) => (n > 99 ? "99+" : String(n));

/** Pixels `PendingBadges` takes: a 12 px icon and 11 px digits per badge, 6 px between them. */
export function badgesWidth(p: PendingCounts): number {
  const shown = [p.conflicts, p.changes, p.behind, p.ahead].filter((n) => n > 0);
  return shown.reduce((sum, n) => sum + 13 + badgeNumber(n).length * 7, (shown.length - 1) * 6);
}

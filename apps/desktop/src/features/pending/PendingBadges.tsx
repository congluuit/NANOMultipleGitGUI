import { ArrowDown, ArrowUp, GitCommitHorizontal, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { badgeNumber, hasPending, pendingText, type PendingCounts } from "./model";

/**
 * What waits in a repository, in the symbols and colors of the "All repositories" window:
 * conflicts, files to commit, commits to pull (down) and to push (up). Nothing when up to date.
 */
export function PendingBadges({
  pending,
  className,
}: {
  pending: PendingCounts | null | undefined;
  className?: string;
}) {
  const { t } = useTranslation();
  if (!hasPending(pending)) return null;
  const badges = [
    { key: "conflicts", n: pending.conflicts, Icon: TriangleAlert, color: "text-danger" },
    { key: "changes", n: pending.changes, Icon: GitCommitHorizontal, color: "text-warning" },
    { key: "behind", n: pending.behind, Icon: ArrowDown, color: "text-info" },
    { key: "ahead", n: pending.ahead, Icon: ArrowUp, color: "text-success" },
  ].filter((b) => b.n > 0);
  return (
    <span
      data-testid="pending-badges"
      className={cn("flex shrink-0 items-center gap-1.5 text-[11px] tabular-nums", className)}
    >
      <span className="sr-only">{pendingText(t, pending)}</span>
      {badges.map(({ key, n, Icon, color }) => (
        <span
          key={key}
          aria-hidden
          data-badge={key}
          className={cn("flex items-center gap-px font-medium", color)}
        >
          <Icon className="size-3" />
          {badgeNumber(n)}
        </span>
      ))}
    </span>
  );
}

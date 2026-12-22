import { render, screen } from "@testing-library/react";
import i18n from "i18next";
import { beforeEach, describe, expect, it } from "vitest";
import { initI18n } from "@/i18n";
import { nextToFetch, OTHERS_STALE_MS } from "@/features/remote/autoFetch";
import { badgeNumber, hasPending, pendingText, sumPending } from "./model";
import { PendingBadges } from "./PendingBadges";

const counts = (changes: number, ahead = 0, behind = 0, conflicts = 0) => ({
  changes,
  ahead,
  behind,
  conflicts,
});

beforeEach(() => {
  initI18n("en");
});

describe("pending work", () => {
  it("adds up repositories, skipping those not read yet", () => {
    const sum = sumPending([counts(2, 1), undefined, counts(3, 0, 4)]);
    expect(sum).toEqual(counts(5, 1, 4));
    expect(hasPending(sumPending([]))).toBe(false);
    expect(badgeNumber(99)).toBe("99");
    expect(badgeNumber(100)).toBe("99+");
  });

  it("says it in words", () => {
    expect(pendingText(i18n.t, counts(1, 2, 1))).toBe(
      "1 file to commit, 1 commit to pull, 2 commits to push",
    );
  });

  it("shows one badge per kind of work, and nothing when up to date", () => {
    const { rerender } = render(<PendingBadges pending={counts(3, 1)} />);
    const badges = screen.getByTestId("pending-badges");
    expect([...badges.querySelectorAll("[data-badge]")].map((b) => b.textContent)).toEqual([
      "3",
      "1",
    ]);
    expect(badges).toHaveTextContent("3 files to commit, 1 commit to push");
    rerender(<PendingBadges pending={counts(0)} />);
    expect(screen.queryByTestId("pending-badges")).not.toBeInTheDocument();
  });
});

describe("nextToFetch", () => {
  const now = 10 * OTHERS_STALE_MS;
  const tabs = [1, 2, 3, 4].map((id) => ({ id, missing: id === 4 }));

  it("takes the repository fetched longest ago, never the active or a missing one", () => {
    const at = { 1: 0, 2: now - 2 * OTHERS_STALE_MS, 3: now - 3 * OTHERS_STALE_MS };
    expect(nextToFetch(tabs, 1, at, now)).toBe(3);
  });

  it("starts with the first tab of the strip and rests when all are recent", () => {
    expect(nextToFetch(tabs, 1, {}, now)).toBe(2);
    expect(nextToFetch(tabs, 1, { 2: now, 3: now }, now)).toBeNull();
  });
});

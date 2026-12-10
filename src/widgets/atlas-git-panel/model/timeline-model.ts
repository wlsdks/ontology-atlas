import { dayBucket, type DayBucket } from "../lib/day-bucket";

/**
 * The timeline's order: one list of sections, and the stretch each row belongs to. The order is
 * fixed so where a row sits says where its work lives: only on the remote, not committed,
 * committed but only here, then shared with the upstream. Where the split is not known (a remote
 * but no upstream, counts or ids git could not read) the commits are one neutral stretch that
 * claims neither.
 *
 * Complexity: O(p + n) for p changed files and n commits read, a constant number of passes; day
 * labels compare each commit's bucket with the one before it, so no grouping map is built.
 */

export type TimelineSection = "remote" | "pending" | "unpushed" | "shared" | "commits";

/** Which commits are only here: known (`tracking`), all of them (`local`, no remote), or unknown. */
export type CommitSplit = "tracking" | "local" | "unknown";

export type CommitStretch = "unpushed" | "shared" | "commits";

export type TimelineItem =
  | { type: "section"; section: TimelineSection }
  | { type: "remote-row"; behind: number }
  | { type: "pending-row"; index: number }
  | { type: "composer" }
  | { type: "day"; bucket: DayBucket }
  | { type: "commit-row"; index: number; stretch: CommitStretch }
  /** Commits only here that touch nothing in the folder, so its list cannot show them. */
  | { type: "outside-row"; count: number };

export interface TimelineInput {
  /** Commits only on the upstream, as of the last fetch; `null` or 0 draws no remote section. */
  behind: number | null;
  /** Changed files in the order the rows draw them (documents, then other files). */
  pendingCount: number;
  /** The commit confirm is open: the composer sits after the changed rows. */
  confirming: boolean;
  /** Commits read, newest first. */
  commits: readonly { isoTime: string }[];
  /**
   * Each commit's stretch, in the order of `commits` (`readCommitScope`): decided by the commit's
   * identity, never by its position, since the list holds only the folder's commits.
   */
  stretches: readonly CommitStretch[];
  /** Only `tracking` draws the remote section; only commits only here under it skip day labels. */
  split: CommitSplit;
  /**
   * Commits only here outside the folder's list (`CommitScope.outsideFolder`): a count is named
   * under only here, so the section holds what its station counts. `"maybe"`, `null` or absent
   * names none.
   */
  outsideFolder?: number | "maybe" | null;
  referenceMs: number;
  locale: string;
  timeZone?: string;
}

export function buildTimeline(input: TimelineInput): TimelineItem[] {
  const items: TimelineItem[] = [];
  const behind = input.behind ?? 0;
  const tracking = input.split === "tracking";
  if (tracking && behind > 0) {
    items.push({ type: "section", section: "remote" });
    items.push({ type: "remote-row", behind });
  }

  if (input.pendingCount > 0) {
    items.push({ type: "section", section: "pending" });
    for (let index = 0; index < input.pendingCount; index += 1) items.push({ type: "pending-row", index });
    if (input.confirming) items.push({ type: "composer" });
  }

  const outside = tracking && typeof input.outsideFolder === "number" ? input.outsideFolder : 0;
  for (const stretch of ["unpushed", "commits", "shared"] as const) {
    const rows = rowsOf(input, stretch);
    const named = stretch === "unpushed" ? outside : 0;
    if (rows.length === 0 && named === 0) continue;
    items.push({ type: "section", section: stretch });
    // Commits only here, with an upstream to compare, are few and recent: no day labels.
    pushCommits(items, input, rows, stretch, stretch !== "unpushed" || !tracking);
    if (named > 0) items.push({ type: "outside-row", count: named });
  }
  return items;
}

/** The indexes of the commits in one stretch, in list order. O(n). */
function rowsOf(input: TimelineInput, stretch: CommitStretch): number[] {
  const rows: number[] = [];
  for (let index = 0; index < input.commits.length; index += 1) {
    if ((input.stretches[index] ?? "commits") === stretch) rows.push(index);
  }
  return rows;
}

function pushCommits(
  items: TimelineItem[],
  input: TimelineInput,
  rows: readonly number[],
  stretch: CommitStretch,
  byDay: boolean,
) {
  let lastKey: string | null = null;
  for (const index of rows) {
    if (byDay) {
      const bucket = dayBucket(input.commits[index].isoTime, input.referenceMs, input.locale, input.timeZone);
      if (bucket && bucket.key !== lastKey) {
        items.push({ type: "day", bucket });
        lastKey = bucket.key;
      }
    }
    items.push({ type: "commit-row", index, stretch });
  }
}

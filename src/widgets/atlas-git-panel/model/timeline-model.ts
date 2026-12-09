import { dayBucket, type DayBucket } from "../lib/day-bucket";

/**
 * The timeline's order: one list of sections, the stretch each row belongs to, and the spine's
 * stroke through it. The order is fixed so where a row sits says where its work lives: only on
 * the remote, not committed, committed but only here, then shared with the upstream. Where the
 * split is not known (a remote but no upstream, or counts git could not read) the commits are one
 * neutral stretch that claims neither.
 *
 * Complexity: O(p + n) for p changed files and n commits read, one pass each; day labels compare
 * each commit's bucket with the one before it, so no grouping map is built.
 */

/**
 * Where a stretch of the timeline lives; the spine's stroke says it (dashed, bold, hairline), and
 * a plain divider stroke where it is not known.
 */
export type Spine = "remote" | "local" | "shared" | "neutral";

export type TimelineSection = "remote" | "pending" | "clean" | "unpushed" | "shared" | "commits";

/** Which commits are only here: known (`tracking`), all of them (`local`, no remote), or unknown. */
export type CommitSplit = "tracking" | "local" | "unknown";

export type CommitStretch = "unpushed" | "shared" | "commits";

/** The ends of a spine run: a row that starts or ends its run draws half a spine. */
export interface SpineEnds {
  spine: Spine;
  first: boolean;
  last: boolean;
}

export type TimelineItem =
  | { type: "section"; section: TimelineSection; count: number | null }
  | ({ type: "remote-row"; behind: number } & SpineEnds)
  | ({ type: "pending-row"; index: number } & SpineEnds)
  | { type: "composer" }
  | ({ type: "day"; bucket: DayBucket } & { spine: Spine; continues: boolean })
  | ({ type: "commit-row"; index: number; stretch: CommitStretch } & SpineEnds);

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
   * How many of the newest commits are only on this computer. With an upstream it is `ahead`;
   * without a remote, every commit read. Ignored when the split is unknown.
   */
  unpushedCount: number;
  /** Only `tracking` has a shared stretch; the other two group their commits by day. */
  split: CommitSplit;
  /** Older commits exist below the last one read: the last stretch's spine continues. */
  hasMore: boolean;
  referenceMs: number;
  locale: string;
  timeZone?: string;
}

export function buildTimeline(input: TimelineInput): TimelineItem[] {
  const items: TimelineItem[] = [];
  const behind = input.behind ?? 0;
  const tracking = input.split === "tracking";
  if (tracking && behind > 0) {
    items.push({ type: "section", section: "remote", count: behind });
    items.push({ type: "remote-row", behind, spine: "remote", first: true, last: true });
  }

  const unpushed =
    input.split === "unknown" ? 0 : Math.max(0, Math.min(input.unpushedCount, input.commits.length));
  // Changed rows and commits only here are one local run: the spine runs through both.
  const localRows = input.pendingCount + unpushed;
  const localContinues = !tracking && input.hasMore && unpushed === input.commits.length;
  let localIndex = 0;
  const localEnds = (): SpineEnds => {
    const position = localIndex++;
    return {
      spine: "local",
      first: position === 0,
      last: position === localRows - 1 && !localContinues,
    };
  };

  if (input.pendingCount > 0) {
    items.push({ type: "section", section: "pending", count: input.pendingCount });
    for (let index = 0; index < input.pendingCount; index += 1) {
      items.push({ type: "pending-row", index, ...localEnds() });
    }
    if (input.confirming) items.push({ type: "composer" });
  }

  if (unpushed > 0) {
    items.push({ type: "section", section: "unpushed", count: unpushed });
    pushCommits(items, input, 0, unpushed, "unpushed", !tracking, localEnds);
  }

  if (input.pendingCount === 0) items.push({ type: "section", section: "clean", count: null });

  if (input.split === "unknown" && input.commits.length > 0) {
    let index = 0;
    const rows = input.commits.length;
    const neutralEnds = (): SpineEnds => {
      const position = index++;
      return { spine: "neutral", first: position === 0, last: position === rows - 1 && !input.hasMore };
    };
    items.push({ type: "section", section: "commits", count: null });
    pushCommits(items, input, 0, rows, "commits", true, neutralEnds);
  }

  if (tracking && input.commits.length > unpushed) {
    const sharedRows = input.commits.length - unpushed;
    let sharedIndex = 0;
    const sharedEnds = (): SpineEnds => {
      const position = sharedIndex++;
      return { spine: "shared", first: position === 0, last: position === sharedRows - 1 && !input.hasMore };
    };
    items.push({ type: "section", section: "shared", count: null });
    pushCommits(items, input, unpushed, input.commits.length, "shared", true, sharedEnds);
  }
  return items;
}

function pushCommits(
  items: TimelineItem[],
  input: TimelineInput,
  from: number,
  to: number,
  stretch: CommitStretch,
  byDay: boolean,
  ends: () => SpineEnds,
) {
  let lastKey: string | null = null;
  for (let index = from; index < to; index += 1) {
    if (byDay) {
      const bucket = dayBucket(input.commits[index].isoTime, input.referenceMs, input.locale, input.timeZone);
      if (bucket && bucket.key !== lastKey) {
        const spine: Spine = stretch === "shared" ? "shared" : stretch === "commits" ? "neutral" : "local";
        items.push({ type: "day", bucket, spine, continues: index !== from });
        lastKey = bucket.key;
      }
    }
    items.push({ type: "commit-row", index, stretch, ...ends() });
  }
}

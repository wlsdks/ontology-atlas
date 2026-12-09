import { dayBucket, type DayBucket } from "../lib/day-bucket";

/**
 * The timeline's order: one list of sections, the stretch each row belongs to, and the spine's
 * stroke through it. The order is fixed so where a row sits says where its work lives: only on
 * the remote, not committed, committed but only here, then shared with the upstream.
 *
 * Complexity: O(p + n) for p changed files and n commits read, one pass each; day labels compare
 * each commit's bucket with the one before it, so no grouping map is built.
 */

/** Where a stretch of the timeline lives; the spine's stroke says it (dashed, bold, hairline). */
export type Spine = "remote" | "local" | "shared";

export type TimelineSection = "remote" | "pending" | "clean" | "unpushed" | "shared";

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
  | ({ type: "commit-row"; index: number; stretch: "unpushed" | "shared" } & SpineEnds);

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
   * without one, every commit read.
   */
  unpushedCount: number;
  /** False without an upstream: there is no shared stretch, and the local commits are grouped by day. */
  tracking: boolean;
  /** Older commits exist below the last one read: the last stretch's spine continues. */
  hasMore: boolean;
  referenceMs: number;
  locale: string;
  timeZone?: string;
}

export function buildTimeline(input: TimelineInput): TimelineItem[] {
  const items: TimelineItem[] = [];
  const behind = input.behind ?? 0;
  if (input.tracking && behind > 0) {
    items.push({ type: "section", section: "remote", count: behind });
    items.push({ type: "remote-row", behind, spine: "remote", first: true, last: true });
  }

  const unpushed = Math.max(0, Math.min(input.unpushedCount, input.commits.length));
  // Changed rows and commits only here are one local run: the spine runs through both.
  const localRows = input.pendingCount + unpushed;
  const localContinues = !input.tracking && input.hasMore && unpushed === input.commits.length;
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
    pushCommits(items, input, 0, unpushed, "unpushed", !input.tracking, localEnds);
  }

  if (input.pendingCount === 0) items.push({ type: "section", section: "clean", count: null });

  if (input.tracking && input.commits.length > unpushed) {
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
  stretch: "unpushed" | "shared",
  byDay: boolean,
  ends: () => SpineEnds,
) {
  let lastKey: string | null = null;
  for (let index = from; index < to; index += 1) {
    if (byDay) {
      const bucket = dayBucket(input.commits[index].isoTime, input.referenceMs, input.locale, input.timeZone);
      if (bucket && bucket.key !== lastKey) {
        items.push({ type: "day", bucket, spine: stretch === "shared" ? "shared" : "local", continues: index !== from });
        lastKey = bucket.key;
      }
    }
    items.push({ type: "commit-row", index, stretch, ...ends() });
  }
}

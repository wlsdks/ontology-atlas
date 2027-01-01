import type { GitPastCommit } from "@/shared/lib/git/repository/history";

import { daysOfLine } from "./days-of-line";
import { keyOfRow, type LandedRow } from "./landed-rows";

/** One line of a column whose heights are all known before it is drawn. */
export type ListItem =
  | { kind: "heading"; key: string; height: number; text: string; beside?: string | null }
  /** The next commit is of this day; `null` stands over what a search found of today. `at` is its section of the branch tree. */
  | { kind: "day"; key: string; height: number; isoTime: string | null; at: number }
  | { kind: "gap"; key: string; height: number }
  /** From here on every commit is in the default branch too. */
  | { kind: "cut"; key: string; height: number }
  /** Heads the section `at` of the branch tree. */
  | { kind: "section"; key: string; height: number; at: number }
  /** Says that the checked-out branch has no commit of its own. */
  | { kind: "held"; key: string; height: number }
  /** `isOffDay` for a commit of another day than the one named over it. */
  | { kind: "row"; key: string; height: number; index: number; isOffDay?: boolean };

/** A changed file. */
export const ROW_HEIGHT = 32;
const GAP_HEIGHT = 10;

/** The file rows, in one list. */
export const fileItems = (paths: readonly string[]): ListItem[] => paths.map((key, index) => ({ kind: "row", key, height: ROW_HEIGHT, index }));

/** A commit wherever it stands, and a day's name over its commits. */
export const COMMIT_HEIGHT = 28;
/** Parts a line of the branch tree from the one over it. */
export const OVER_A_LINE = 8;
/** The line that parts a branch's own commits from the shared ones, with the room over and under it. */
const CUT_HEIGHT = 40;

/** The day that the line at `place` is of, `null` for today, or the merge whose commits it is among. */
export function placeOfLine(items: readonly ListItem[], rows: readonly LandedRow[], place: number): { day: string | null } | { merge: GitPastCommit } {
  // The room under a merge belongs to what follows.
  const line = items[items[place]?.kind === "gap" ? place + 1 : place];
  const row = line?.kind === "row" ? rows[line.index] : undefined;
  if (row && row.kind !== "landed") {
    const merge = rows.find((each) => each.kind === "landed" && each.commit.hash === row.merge);
    if (merge?.kind === "landed") return { merge: merge.commit };
  }
  const day = items.findLast((item, at) => at <= place && item.kind === "day");
  return { day: day?.kind === "day" ? day.isoTime : null };
}

/** The history's rows, the days as `daysOfLine` names them, and a gap under what a merge brought. The cut stands over the commit `cutAt`. A list with `hasHead` has a line over its first row whatever its day. */
export function commitItems(rows: readonly LandedRow[], now: Date, { cutAt = null, hasHead = false }: { cutAt?: string | null; hasHead?: boolean } = {}): ListItem[] {
  const items: ListItem[] = [];
  const days = daysOfLine(now);
  for (const [index, row] of rows.entries()) {
    const key = keyOfRow(row);
    const before = rows[index - 1];
    if (row.kind === "landed") {
      if (before && before.kind !== "landed") items.push({ kind: "gap", key: `under ${keyOfRow(before)}`, height: GAP_HEIGHT });
      if (row.commit.hash === cutAt) items.push({ kind: "cut", key: "cut", height: CUT_HEIGHT });
      const isOlder = days.begins(row.commit.isoTime);
      if (isOlder || (hasHead && index === 0)) items.push({ kind: "day", key: `above ${key}`, height: COMMIT_HEIGHT, isoTime: isOlder ? row.commit.isoTime : null, at: 0 });
    }
    items.push({ kind: "row", key: row.kind === "merged" ? `${row.merge} ${key}` : key, height: COMMIT_HEIGHT, index, isOffDay: row.kind === "landed" ? days.isOff(row.commit.isoTime) : row.kind === "merged" && days.beside(row.commit.isoTime) });
  }
  return items;
}

import type { GitPastCommit } from "@/shared/lib/git/repository/history";

import { keyOfRow, type LandedRow } from "./landed-rows";

/** One line of a column whose heights are all known before it is drawn. */
export type ListItem =
  | { kind: "heading"; key: string; height: number; text: string; beside?: string | null }
  | { kind: "gap"; key: string; height: number }
  /** From here on every commit is in the default branch too. */
  | { kind: "cut"; key: string; height: number }
  /** Heads the section `at` of the branch tree. */
  | { kind: "section"; key: string; height: number; at: number }
  /** Says that the checked-out branch has no commit of its own. */
  | { kind: "held"; key: string; height: number }
  | { kind: "row"; key: string; height: number; index: number };

/** A changed file. */
export const ROW_HEIGHT = 32;
const GAP_HEIGHT = 10;

/** The file rows, in one list. */
export const fileItems = (paths: readonly string[]): ListItem[] => paths.map((key, index) => ({ kind: "row", key, height: ROW_HEIGHT, index }));

/** A commit, whether made on the branch or brought by a merge. */
const COMMIT_HEIGHT = 32;
/** A day's name, 20 high, and the room under it; one that is not the first stands apart from the commits over it. */
export const DAY_HEIGHT = 32;
export const OVER_A_DAY = 8;
/** The line that parts a branch's own commits from the shared ones, with the room over and under it. */
const CUT_HEIGHT = 40;

/** What stands over the commits of one day. */
export interface CommitsHeading {
  text: string;
  beside: string | null;
}

/** The day that the line at `place` is of, or the merge whose commits it is among. */
export function placeOfLine(items: readonly ListItem[], rows: readonly LandedRow[], place: number): { day: CommitsHeading } | { merge: GitPastCommit } | null {
  // The room over a day still belongs to the day before.
  const line = items[items[place]?.kind === "gap" && items[place + 1]?.kind === "row" ? place + 1 : place];
  const row = line?.kind === "row" ? rows[line.index] : undefined;
  if (row && row.kind !== "landed") {
    const merge = rows.find((each) => each.kind === "landed" && each.commit.hash === row.merge);
    if (merge?.kind === "landed") return { merge: merge.commit };
  }
  const heading = items.findLast((item, at) => at <= place && item.kind === "heading");
  return heading?.kind === "heading" ? { day: { text: heading.text, beside: heading.beside ?? null } } : null;
}

/** The history's rows, a heading over the first and wherever `headingOf` answers other words than before, and a gap under what a merge brought. The cut stands over the commit `cutAt`. */
export function commitItems(rows: readonly LandedRow[], headingOf: (isoTime: string) => CommitsHeading, cutAt: string | null = null): ListItem[] {
  const items: ListItem[] = [];
  let shown: string | null = null;
  for (const [index, row] of rows.entries()) {
    const key = keyOfRow(row);
    const before = rows[index - 1];
    if (row.kind === "landed") {
      if (before && before.kind !== "landed") items.push({ kind: "gap", key: `under ${keyOfRow(before)}`, height: GAP_HEIGHT });
      if (row.commit.hash === cutAt) items.push({ kind: "cut", key: "cut", height: CUT_HEIGHT });
      const heading = headingOf(row.commit.isoTime);
      const words = `${heading.text}|${heading.beside}`;
      if (words !== shown) {
        if (shown !== null) items.push({ kind: "gap", key: `over ${key}`, height: OVER_A_DAY });
        items.push({ kind: "heading", key: `above ${key}`, height: DAY_HEIGHT, ...heading });
        shown = words;
      }
    }
    items.push({ kind: "row", key: row.kind === "merged" ? `${row.merge} ${key}` : key, height: COMMIT_HEIGHT, index });
  }
  return items;
}

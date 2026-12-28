import type { GitPastCommit } from "@/shared/lib/git/repository/history";

import type { RowGroup } from "./folder-groups";
import { keyOfRow, type LandedRow } from "./landed-rows";

/** One line of a column whose heights are all known before it is drawn. */
export type ListItem =
  | { kind: "heading"; key: string; height: number; text: string; beside?: string | null }
  | { kind: "gap"; key: string; height: number }
  /** From here on every commit is in the default branch too. */
  | { kind: "cut"; key: string; height: number }
  | { kind: "row"; key: string; height: number; index: number };

export const ROW_HEIGHT = 28;
/** A heading's 24 and the 10 above it. */
export const HEADING_HEIGHT = 34;
const GAP_HEIGHT = 10;

/** The file rows and their folder headings, in one list. `keyOf` names a row across reads. */
export function fileItems(groups: readonly RowGroup[], keyOf: (index: number) => string): ListItem[] {
  const items: ListItem[] = [];
  for (const group of groups) {
    const key = `above ${keyOf(group.start)}`;
    if (group.heading !== null) items.push({ kind: "heading", key, height: HEADING_HEIGHT, text: group.heading });
    else items.push({ kind: "gap", key, height: GAP_HEIGHT });
    for (let index = group.start; index < group.end; index += 1) {
      items.push({ kind: "row", key: keyOf(index), height: ROW_HEIGHT, index });
    }
  }
  return items;
}

/** A commit, whether made on the branch or brought by a merge. */
const COMMIT_HEIGHT = 32;
/** A day's name, 20 high, and the room over and under it. */
export const DAY_HEIGHT = 40;
/** The line that parts a branch's own commits from the shared ones, with the room over and under it. */
const CUT_HEIGHT = 40;

/** What stands over the commits of one day. */
export interface CommitsHeading {
  text: string;
  beside: string | null;
}

/** The day that the line at `place` is of, or the merge whose commits it is among. */
export function placeOfLine(items: readonly ListItem[], rows: readonly LandedRow[], place: number): { day: CommitsHeading } | { merge: GitPastCommit } | null {
  const line = items[items[place]?.kind === "gap" ? place + 1 : place];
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
        items.push({ kind: "heading", key: `above ${key}`, height: DAY_HEIGHT, ...heading });
        shown = words;
      }
    }
    items.push({ kind: "row", key: row.kind === "merged" ? `${row.merge} ${key}` : key, height: COMMIT_HEIGHT, index });
  }
  return items;
}

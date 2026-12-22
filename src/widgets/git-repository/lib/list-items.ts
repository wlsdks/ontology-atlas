import type { RowGroup } from "./folder-groups";

/** One line of a column whose heights are all known before it is drawn. */
export type ListItem =
  | { kind: "heading"; key: string; height: number; text: string }
  | { kind: "gap"; key: string; height: number }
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

/** The commit rows under one heading a day; `dayOf` answers the heading's words, or `null` for no headings. */
export function commitItems(
  commits: readonly { hash: string; isoTime: string }[],
  dayOf: ((isoTime: string) => string) | null,
): ListItem[] {
  const items: ListItem[] = [];
  let shownDay: string | null = null;
  for (const [index, commit] of commits.entries()) {
    const day = dayOf ? dayOf(commit.isoTime) : null;
    if (day !== null && day !== shownDay) {
      items.push({ kind: "heading", key: `day ${commit.hash}`, height: HEADING_HEIGHT, text: day });
      shownDay = day;
    }
    items.push({ kind: "row", key: commit.hash, height: ROW_HEIGHT, index });
  }
  return items;
}

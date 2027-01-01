import type { ListItem } from "./list-items";
import { LANE_MIDDLE, type Stroke } from "./tree/lanes";

/**
 * The line beside what the default branch does not hold yet: the first `ownRows` rows, from the middle of the first
 * to the cut, where a tick ends it. It runs on while the cut is not read.
 */
export function ownLane(items: readonly ListItem[], ownRows: number): Stroke[] {
  if (ownRows === 0) return [];
  const own = { ink: "trunk", isDotted: false, x: LANE_MIDDLE } as const;
  let top = 0;
  let from: number | null = null;
  for (const item of items) {
    const middle = top + item.height / 2;
    if (item.kind === "row") from ??= middle;
    if (item.kind === "cut") return from === null ? [] : [{ ...own, kind: "line", from, to: middle }, { ...own, kind: "tick", from: middle, to: middle }];
    top += item.height;
  }
  return from === null ? [] : [{ ...own, kind: "line", from, to: top }];
}

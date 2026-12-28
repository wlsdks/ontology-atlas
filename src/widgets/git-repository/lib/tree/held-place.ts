import type { ListItem } from "../list-items";

/** How far the first row at or below `at` that both columns hold stands lower in `now` than in `before`; 0 where they share none. */
export function movedBy(before: readonly ListItem[], now: readonly ListItem[], at: number): number {
  const tops = new Map<string, number>();
  let top = 0;
  for (const item of now) {
    if (item.kind === "row") tops.set(item.key, top);
    top += item.height;
  }
  top = 0;
  for (const item of before) {
    const other = item.kind === "row" && top + item.height > at ? tops.get(item.key) : undefined;
    if (other !== undefined) return other - top;
    top += item.height;
  }
  return 0;
}

export interface TabRow {
  /** Of every tab, in order. */
  widths: readonly number[];
  /** The tab that always stands; -1 for none. */
  openIndex: number;
  gapPx: number;
  roomPx: number;
  /** Of the press that holds the tabs left out. */
  morePx: number;
}

/** The tabs that stand in the row, in order: the first ones, and the open one in place of the last where it is further on. O(n). */
export function tabsThatFit({ widths, openIndex, gapPx, roomPx, morePx }: TabRow): number[] {
  const all = widths.map((_, index) => index);
  const whole = widths.reduce((sum, width) => sum + width, 0) + gapPx * Math.max(0, widths.length - 1);
  if (whole <= roomPx) return all;
  let left = roomPx - morePx - (widths[openIndex] === undefined ? 0 : widths[openIndex] + gapPx);
  const shown: number[] = [];
  for (const index of all) {
    if (index === openIndex) continue;
    left -= widths[index]! + gapPx;
    if (left < 0) break;
    shown.push(index);
  }
  return (openIndex === -1 ? shown : [...shown, openIndex]).sort((a, b) => a - b);
}

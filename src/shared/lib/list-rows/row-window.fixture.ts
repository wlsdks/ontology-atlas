import type { WindowedRows } from "./use-windowed-rows";

/**
 * The linear reference `RowHeightIndex.window` must match, O(rows): which rows a viewport sees,
 * given every row's height (measured or estimated) and the gap the list draws between rows.
 * `viewportTop` is measured from the first row's top edge.
 */
export function windowRows(
  heights: ArrayLike<number>,
  gap: number,
  viewportTop: number,
  viewportHeight: number,
  overscan: number,
): WindowedRows {
  const count = heights.length;
  if (count === 0) return { start: 0, end: 0, before: 0, after: 0 };
  let start = 0;
  let y = 0;
  while (start < count && y + heights[start] + gap <= viewportTop) {
    y += heights[start] + gap;
    start += 1;
  }
  let end = start;
  let yEnd = y;
  while (end < count && yEnd < viewportTop + viewportHeight) {
    yEnd += heights[end] + gap;
    end += 1;
  }
  start = Math.max(0, start - overscan);
  end = Math.min(count, end + overscan);
  let before = 0;
  for (let i = 0; i < start; i += 1) before += heights[i] + gap;
  let after = 0;
  for (let i = end; i < count; i += 1) after += heights[i] + gap;
  return { start, end, before, after };
}

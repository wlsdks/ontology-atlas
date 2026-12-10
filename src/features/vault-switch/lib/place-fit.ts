/**
 * How much of a place line's shared head stands before its ellipsis. A CSS ellipsis drops whole
 * glyphs and leaves the rest of its box empty, so the part after it sat a glyph's width away or
 * none; cut here, the head ends at its ellipsis and the next part follows it directly.
 *
 * `widthOf(count)` is the drawn width of the head's first `count` characters. Returns `null` when
 * the whole head fits in `room`, else the most characters that fit with the ellipsis after them.
 *
 * Complexity: O(log n) width reads for n characters (a binary search over prefix widths).
 */
export function fitPlaceHead(widthOf: (count: number) => number, length: number, ellipsisWidth: number, room: number): number | null {
  if (widthOf(length) <= room) return null;
  let low = 0;
  let high = length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (widthOf(middle) + ellipsisWidth <= room) low = middle;
    else high = middle - 1;
  }
  return low;
}

/**
 * How much of a place line's shared head stands before its ellipsis. A CSS ellipsis drops whole
 * glyphs and leaves the rest of its box empty, so the part after it sat a glyph's width away or
 * none; cut here, the head ends at its ellipsis and the next part follows it directly.
 *
 * `widthOf(count)` is the drawn width of the head's first `count` UTF-16 units. `cuts` are the
 * offsets a cut may stand at, ascending from 0 to the head's length (see `graphemeCuts`). Returns
 * `null` when the whole head fits in `room`, else the longest cut that fits with the ellipsis after
 * it.
 *
 * Complexity: O(log n) width reads for n cuts (a binary search over prefix widths).
 */
export function fitPlaceHead(widthOf: (count: number) => number, cuts: readonly number[], ellipsisWidth: number, room: number): number | null {
  const length = cuts.at(-1) ?? 0;
  if (widthOf(length) <= room) return null;
  let low = 0;
  let high = cuts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (widthOf(cuts[middle]!) + ellipsisWidth <= room) low = middle;
    else high = middle - 1;
  }
  return cuts[low] ?? 0;
}

const graphemes = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

/**
 * Where `text` may be cut without splitting a character as it is read: an emoji with its joiners
 * and modifiers, or a Hangul syllable stored as separate jamo (NFD, as macOS names folders), stays
 * whole. Offsets in UTF-16 units, from 0 to `text.length`. Without `Intl.Segmenter` it falls back to
 * code points, which at least never splits a surrogate pair. O(n).
 */
export function graphemeCuts(text: string): number[] {
  const cuts = [0];
  if (graphemes) {
    for (const { index, segment } of graphemes.segment(text)) cuts.push(index + segment.length);
  } else {
    let offset = 0;
    for (const point of text) cuts.push((offset += point.length));
  }
  return cuts;
}

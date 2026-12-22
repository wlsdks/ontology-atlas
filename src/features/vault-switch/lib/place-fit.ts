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

/** The parts of a line cut in its middle: what stands before the ellipsis and what stands after it. */
export interface MiddleCut {
  /** End of the kept head, in UTF-16 units. */
  head: number;
  /** Start of the kept tail, in UTF-16 units. */
  tail: number;
}

const separator = /[\\/]/;

/** How many folders at the end of `path` tell it from every one of `others`: two, or more while another path ends the same. */
export function foldersToKeep(path: string, others: readonly string[]): number {
  const segments = path.split(separator);
  const rest = others.filter((other) => other !== path).map((other) => other.split(separator));
  for (let kept = 2; kept < segments.length; kept += 1) {
    const end = segments.slice(-kept).join('/');
    if (!rest.some((other) => other.slice(-kept).join('/') === end)) return kept;
  }
  return Math.max(2, segments.length);
}

/**
 * Where a path too long for `room` is cut in its middle: its last `keptFolders` stand, and as many
 * whole folders from its start as fit. When the end alone is too long, letters give way instead,
 * more of them kept at the end. `widthOf(from, to)` is the drawn width of that span and `cuts` are
 * the offsets of `graphemeCuts`. `null` when the whole path fits.
 *
 * Complexity: O(folders + log n) width reads for n cuts.
 */
export function fitPath(text: string, keptFolders: number, widthOf: (from: number, to: number) => number, cuts: readonly number[], ellipsisWidth: number, room: number): MiddleCut | null {
  if (text.length === 0 || widthOf(0, text.length) <= room) return null;
  const separators = Array.from(text.matchAll(/[\\/]/g), (match) => match.index);
  const fits = (cut: MiddleCut) => widthOf(0, cut.head) + ellipsisWidth + widthOf(cut.tail, text.length) <= room;
  const tail = separators.at(-keptFolders);
  if (tail !== undefined) {
    for (const head of separators.filter((at) => at > 0 && at < tail).toReversed()) {
      const cut = { head: head + 1, tail };
      if (fits(cut)) return cut;
    }
  }
  return fitLetters(cuts, fits);
}

/** Of the letters kept, the share at the end: a path's last folders tell two of them apart more often than its first. */
const TAIL_SHARE = 0.85;

function fitLetters(cuts: readonly number[], fits: (cut: MiddleCut) => boolean): MiddleCut {
  const count = cuts.length - 1;
  const cutKeeping = (kept: number): MiddleCut => {
    const tail = Math.ceil(kept * TAIL_SHARE);
    return { head: cuts[kept - tail] ?? 0, tail: cuts[count - tail] ?? 0 };
  };
  let low = 0;
  let high = Math.max(0, count - 1);
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(cutKeeping(middle))) low = middle;
    else high = middle - 1;
  }
  return cutKeeping(low);
}

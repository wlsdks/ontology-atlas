/** One line of a source as the dialog draws it: its text, and the part of it the quote covers. */
export interface SourceLine {
  text: string;
  /** `[start, end)` in `text`, or null when the quote does not touch this line. */
  mark: readonly [number, number] | null;
}

/** The lines, and the index of the first one the quote touches, null when the quote is not found. */
export interface QuoteInSource {
  lines: SourceLine[];
  first: number | null;
}

/**
 * `text` squashed as the quote check squashes it (NFC, every run of whitespace one space, none at
 * either end), and for each squashed character the index in `text` it came from; the last entry
 * is the end of the last character kept.
 */
function squashWithPlaces(text: string): { squashed: string; places: number[] } {
  let squashed = '';
  const places: number[] = [];
  let pendingSpace = -1;
  let end = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (/\s/.test(char)) {
      if (squashed.length > 0 && pendingSpace < 0) pendingSpace = index;
      continue;
    }
    if (pendingSpace >= 0) {
      squashed += ' ';
      places.push(pendingSpace);
      pendingSpace = -1;
    }
    squashed += char;
    places.push(index);
    end = index + 1;
  }
  places.push(end);
  return { squashed, places };
}

/**
 * Where `quote` sits in a source read as `units`, compared the way the folder's quote check
 * compares it, so a quote that runs over a line break is found and marked on each line it covers.
 * Each line's text is in NFC: the same letters the file shows, and the offsets a mark needs.
 */
export function quoteInSource(units: readonly { text: string }[], quote: string): QuoteInSource {
  const pieces = units.map((unit) => {
    const text = unit.text.normalize('NFC');
    return { text, ...squashWithPlaces(text) };
  });
  const wanted = squashWithPlaces(quote.normalize('NFC')).squashed;
  let joined = '';
  const offsets = pieces.map((piece) => {
    if (piece.squashed.length === 0) return -1;
    if (joined.length > 0) joined += ' ';
    const offset = joined.length;
    joined += piece.squashed;
    return offset;
  });
  const start = wanted.length > 0 ? joined.indexOf(wanted) : -1;
  const end = start + wanted.length;
  let first: number | null = null;
  const lines = pieces.map((piece, index): SourceLine => {
    const offset = offsets[index]!;
    if (start < 0 || offset < 0) return { text: piece.text, mark: null };
    const from = Math.max(start, offset) - offset;
    const to = Math.min(end, offset + piece.squashed.length) - offset;
    if (from >= to) return { text: piece.text, mark: null };
    if (first === null) first = index;
    return { text: piece.text, mark: [piece.places[from]!, piece.places[to]!] };
  });
  return { lines, first };
}

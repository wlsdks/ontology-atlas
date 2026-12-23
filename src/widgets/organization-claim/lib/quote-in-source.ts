import { drawnPart, pieceText } from '@/shared/lib/library/drawn-part';
import { buildPhraseMatcher } from '@/shared/lib/search-match/highlight-match';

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

/** `[from, to)` of `text` without the whitespace at either end, or null when nothing else is in it. */
function withoutEdges(text: string, from: number, to: number): readonly [number, number] | null {
  let start = from;
  let end = to;
  while (start < end && /\s/.test(text[start]!)) start += 1;
  while (end > start && /\s/.test(text[end - 1]!)) end -= 1;
  return start < end ? [start, end] : null;
}

/**
 * Where `quote` sits in a source read as `units`, compared the way the folder's quote check
 * compares it (NFC, a run of whitespace as one space), so a quote that runs over a line break is
 * found and marked on each line it covers. Each line's text is in NFC: the same letters the file
 * shows, and the offsets a mark needs. The text is searched as it is: a copy of 60 million
 * characters with a place for each took 5 GB.
 */
export function quoteInSource(units: readonly { text: string }[], quote: string): QuoteInSource {
  const texts = units.map((unit) => unit.text.normalize('NFC'));
  const found = buildPhraseMatcher(quote.normalize('NFC'), '')?.exec(texts.join('\n'));
  if (!found) return { lines: texts.map((text) => ({ text, mark: null })), first: null };
  const end = found.index + found[0].length;
  let offset = 0;
  const lines = texts.map((text): SourceLine => {
    const from = Math.max(0, found.index - offset);
    const to = Math.min(text.length, end - offset);
    offset += text.length + 1;
    return { text, mark: withoutEdges(text, from, to) };
  });
  return { lines, first: lines.findIndex((line) => line.mark) };
}

/** The part of a source the dialog draws, around the quote when it is found. */
export interface DrawnQuote {
  lines: SourceLine[];
  found: boolean;
  /** Characters drawn, and in the whole text. */
  shown: number;
  total: number;
}

/** `source` cut to what a screen may hold, each mark moved with its text. */
export function drawnQuote({ lines, first }: QuoteInSource): DrawnQuote {
  const around = first === null ? null : { index: first, at: lines[first]!.mark![0] };
  const part = drawnPart(lines.map((line) => line.text), around);
  return {
    found: first !== null,
    shown: part.shown,
    total: part.total,
    lines: part.pieces.map(({ index, from, to }) => {
      const { text, mark } = lines[index]!;
      const moved = (at: number) => Math.min(Math.max(at, from), to) - from + (from > 0 ? 1 : 0);
      return { text: pieceText(text, { from, to }), mark: mark && [moved(mark[0]), moved(mark[1])] };
    }),
  };
}

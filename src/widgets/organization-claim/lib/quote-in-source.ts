import { drawnPart, pieceText } from '@/shared/lib/library/drawn-part';
import type { SourceUnits } from '@/shared/lib/library/source-text-client';
import { buildPhraseMatcher, escapeRegExpToken } from '@/shared/lib/search-match/highlight-match';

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

/** The pieces of a quote from an HTML file: a tag, a reference such as `&amp;`, or one character. */
const MARKUP_PIECE = /<[^<>]+>|&#?\w+;|\S/gu;

/** The character a reference stands for, by the page's own parser, which runs and loads nothing. */
const characterOf = (reference: string) => new DOMParser().parseFromString(reference, 'text/html').documentElement.textContent.trim();

/** `quote` as patterns, one for each letter that has to be there. */
function letterPatterns(quote: string, format: SourceUnits['format']): string[] {
  if (format === 'html') {
    return (quote.match(MARKUP_PIECE) ?? [])
      .filter((piece) => !/^<./.test(piece))
      .map((piece) => (/^&./.test(piece) ? `(?:${escapeRegExpToken(piece)}|${escapeRegExpToken(characterOf(piece))})` : escapeRegExpToken(piece)));
  }
  const letters = quote.match(/\S/gu) ?? [];
  if (format !== 'xlsx') return letters.map(escapeRegExpToken);
  return letters
    .filter((letter, index) => letter !== '|' || letters[index - 1] !== '|')
    .map((letter) => (letter === '|' ? '\\|(?:\\s*\\|)*' : escapeRegExpToken(letter)));
}

/**
 * Finds a quote whose letters are all there in order while what stands between them differs:
 * whitespace anywhere or nowhere; in a workbook an empty cell (`a | | c` and `a | c`); in an HTML
 * file, whose quotes the folder checks against the file with its markup, a tag, and a reference
 * where the text read has its character. Without this the dialog would call a quote missing that
 * the folder accepted.
 */
function looseMatcher(quote: string, format: SourceUnits['format']): RegExp | null {
  const letters = letterPatterns(quote, format);
  return letters.length > 0 ? new RegExp(letters.join('\\s*'), 'u') : null;
}

/**
 * Where `quote` sits in a source read as `units`, compared the way the folder's quote check
 * compares it (NFC, a run of whitespace as one space), so a quote that runs over a line break is
 * found and marked on each line it covers; failing that, as `looseMatcher` does. Each line's text
 * is in NFC: the same letters the file shows, and the offsets a mark needs. The text is searched as
 * it is: a copy of 60 million characters with a place for each took 5 GB.
 */
export function quoteInSource(units: readonly { text: string }[], quote: string, format: SourceUnits['format']): QuoteInSource {
  const texts = units.map((unit) => unit.text.normalize('NFC'));
  const composed = quote.normalize('NFC');
  const exact = buildPhraseMatcher(composed, '');
  const text = exact ? texts.join('\n') : '';
  const found = exact && (exact.exec(text) ?? looseMatcher(composed, format)?.exec(text));
  if (!found) return { lines: texts.map((text) => ({ text, mark: null })), first: null };
  const end = found.index + found[0].length;
  let offset = 0;
  const lines = texts.map((text): SourceLine => {
    const from = Math.max(0, found.index - offset);
    const to = Math.min(text.length, end - offset);
    offset += text.length + 1;
    return { text, mark: withoutEdges(text, from, to) };
  });
  const first = lines.findIndex((line) => line.mark);
  return { lines, first: first < 0 ? null : first };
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

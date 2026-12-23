/**
 * How much of a file's own text a screen puts on the page. WebKit lays out every character it is
 * given, seen or not: one line of 60 million took the page to 7 GB and no answer, and 100,000 take
 * under a tenth of a second. A screen that shows less than the file says so.
 */
export const DRAWN_CHARS = 100_000;
export const DRAWN_LINES = 800;
const CHARS_BEFORE = 25_000;
const LINES_BEFORE = 200;

/** The stretch `[from, to)` of the line at `index`. */
export interface DrawnPiece {
  index: number;
  from: number;
  to: number;
}

export interface DrawnPart {
  pieces: DrawnPiece[];
  /** Characters in the pieces, and in all the lines. */
  shown: number;
  total: number;
}

/** `at` stands between the two halves of one character. */
const splitsCharacter = (text: string, at: number) => at > 0 && text.charCodeAt(at) >= 0xdc00 && text.charCodeAt(at) <= 0xdfff;

/** Where the stretch before `around` begins: up to 200 lines and 25,000 characters above it. */
function startBefore(lines: readonly string[], around: { index: number; at: number }): { index: number; from: number } {
  let { index } = around;
  let from = Math.max(0, around.at - CHARS_BEFORE);
  let room = CHARS_BEFORE - (around.at - from);
  while (from === 0 && room > 0 && index > 0 && around.index - index < LINES_BEFORE) {
    index -= 1;
    from = Math.max(0, lines[index]!.length - room);
    room -= lines[index]!.length - from;
  }
  return { index, from: splitsCharacter(lines[index]!, from) ? from + 1 : from };
}

/**
 * The part of `lines` a screen draws: all of them when they fit, else a stretch that starts a
 * little before `around` or, without one, at the first line. `times` is how many such stretches a
 * reader asked for, one after another. O(lines).
 */
export function drawnPart(lines: readonly string[], around: { index: number; at: number } | null = null, times = 1): DrawnPart {
  const maxLines = DRAWN_LINES * times;
  const maxChars = DRAWN_CHARS * times;
  const total = lines.reduce((sum, line) => sum + line.length, 0);
  const fits = lines.length <= maxLines && total <= maxChars;
  const start = fits || !around ? { index: 0, from: 0 } : startBefore(lines, around);
  const pieces: DrawnPiece[] = [];
  let shown = 0;
  for (let index = start.index; index < lines.length && pieces.length < maxLines && shown < maxChars; index += 1) {
    const line = lines[index]!;
    const from = index === start.index ? start.from : 0;
    let to = Math.min(line.length, from + maxChars - shown);
    if (splitsCharacter(line, to)) to -= 1;
    pieces.push({ index, from, to });
    shown += to - from;
    if (to < line.length) break;
  }
  return { pieces, shown, total };
}

/** The piece's text, with an ellipsis at each end where its line goes on. */
export function pieceText(line: string, { from, to }: Pick<DrawnPiece, 'from' | 'to'>): string {
  return `${from > 0 ? '…' : ''}${line.slice(from, to)}${to < line.length ? '…' : ''}`;
}

/** A line that stands beside others, as a heading in a list, says itself in this many characters. */
const LINE_CHARS = 400;

/** The start of `text`, at most `max` characters of it, with an ellipsis when it goes on. */
export function textStart(text: string, max: number = LINE_CHARS): string {
  const to = Math.min(text.length, max);
  return pieceText(text, { from: 0, to: splitsCharacter(text, to) ? to - 1 : to });
}

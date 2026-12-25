/** A result's text: its lines, its blanks (`[[name]]`), and the words an earlier text did not have. */

export interface Piece {
  text: string;
  /** The name of the blank it is, as the result writes it; `null` for words. */
  blank: string | null;
  /** Words the earlier text did not have. */
  changed: boolean;
}

/** What tells two blanks are one: names differ between runs in case, spaces, `_` and composition. */
export const blankKey = (name: string) => name.normalize('NFC').replace(/[\s_]+/gu, ' ').trim().toLowerCase();

export const blankLabel = (name: string) => name.replace(/_/gu, ' ').trim();

const BLANK = /(\[\[.+?\]\])/u;
/** Scripts written without spaces between words. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/** Chinese and Japanese are cut by the segmenter; everything else at its spaces, as it is read. */
function wordsOf(text: string): string[] {
  return text.split(/(?<=\s)/u).filter(Boolean).flatMap((part) =>
    UNSPACED.test(part) ? Array.from(new Intl.Segmenter(undefined, { granularity: 'word' }).segment(part), ({ segment }) => segment) : [part]);
}

const cut = (text: string) => text.split(BLANK).filter(Boolean).flatMap((part): Piece[] =>
  BLANK.test(part)
    ? [{ text: part, blank: part.slice(2, -2), changed: false }]
    : wordsOf(part).map((word) => ({ text: word, blank: null, changed: false })));

const isSame = (a: Piece, b: Piece) => a.text.trim() === b.text.trim();
/** Past this many comparisons the words between the common start and end all count as changed. */
const COMPARISONS_MAX = 1_000_000;

/** Past this share of new words, marks would say no more than "it is written anew". */
const NEW_WORDS_MAX = 1 / 3;
const figuresIn = (text: string) => text.match(/\p{Nd}(?:[\p{Nd}.,:]*\p{Nd})?/gu) ?? [];

/** Marks the words of `now` that `was` did not have; of a text written anew, only its new figures. */
function marked(now: Piece[], was: Piece[]): Piece[] {
  const pieces = compared(now, was);
  const words = pieces.filter((piece) => piece.blank === null && piece.text.trim());
  if (words.filter((piece) => piece.changed).length <= words.length * NEW_WORDS_MAX) return pieces;
  const known = new Set(was.flatMap((piece) => figuresIn(piece.text)));
  return pieces.map((piece) => ({ ...piece, changed: piece.changed && figuresIn(piece.text).some((figure) => !known.has(figure)) }));
}

/** By their longest common run in order. */
function compared(now: Piece[], was: Piece[]): Piece[] {
  let start = 0;
  while (start < now.length && start < was.length && isSame(now[start]!, was[start]!)) start += 1;
  let end = 0;
  while (end < now.length - start && end < was.length - start && isSame(now.at(-1 - end)!, was.at(-1 - end)!)) end += 1;
  const middle = now.slice(start, now.length - end);
  const before = was.slice(start, was.length - end);
  const width = before.length + 1;
  const common = middle.length * width <= COMPARISONS_MAX ? new Uint32Array((middle.length + 1) * width) : null;
  if (common) {
    for (let i = middle.length - 1; i >= 0; i -= 1) {
      for (let j = before.length - 1; j >= 0; j -= 1) {
        common[i * width + j] = isSame(middle[i]!, before[j]!)
          ? common[(i + 1) * width + j + 1]! + 1
          : Math.max(common[(i + 1) * width + j]!, common[i * width + j + 1]!);
      }
    }
  }
  const out = now.slice(0, start);
  let j = 0;
  middle.forEach((piece, i) => {
    while (common && j < before.length && !isSame(piece, before[j]!) && common[i * width + j + 1]! >= common[(i + 1) * width + j]!) j += 1;
    const stood = common !== null && j < before.length && isSame(piece, before[j]!);
    if (stood) j += 1;
    out.push(stood || piece.blank !== null || !piece.text.trim() ? piece : { ...piece, changed: true });
  });
  return [...out, ...now.slice(now.length - end)];
}

/** One piece for words side by side that are marked alike: a mark holds the spaces between its words and none after them. */
function joined(line: readonly Piece[]): Piece[] {
  const out: Piece[] = [];
  const add = (text: string, isChanged: boolean) => {
    const last = out.at(-1);
    if (last?.blank === null && last.changed === isChanged) last.text += text;
    else out.push({ text, blank: null, changed: isChanged });
  };
  for (const piece of line) {
    if (piece.blank !== null) {
      out.push(piece);
      continue;
    }
    const space = out.at(-1);
    if (piece.changed && out.at(-2)?.changed && space?.blank === null && !space.text.trim()) {
      out.pop();
      add(space.text, true);
    }
    const words = piece.changed ? piece.text.trimEnd() : piece.text;
    add(words, piece.changed);
    if (words !== piece.text) add(piece.text.slice(words.length), false);
  }
  return out;
}

/** The lines of `text`; with `was`, the words it did not have are marked. */
export function resultLines(text: string, was: string | null): Piece[][] {
  const pieces = was === null ? cut(text) : marked(cut(text), cut(was));
  const lines: Piece[][] = [[]];
  for (const piece of pieces) {
    piece.text.split('\n').forEach((part, at) => {
      if (at > 0) lines.push([]);
      if (part) lines.at(-1)!.push({ ...piece, text: part });
    });
  }
  return lines.map(joined);
}

/** Whether the words before a blank already name it, as in `Delivery: ` or `Regulars (`: there it says how it stands, not its name again. */
export const isBehindLabel = (before: string, after: string) => /[:：(（]\s*$/u.test(before) && /^\s*([).,）。、，]|$)/u.test(after);

/** The result as it is read, for the clipboard: `wordsIn` says what stands in a blank, or `null` for `[name]`. */
export const copiedText = (text: string, wordsIn: (key: string) => string | null) =>
  text.replace(/\[\[(.+?)\]\]/gu, (_, name: string) => wordsIn(blankKey(name)) ?? `[${blankLabel(name)}]`);

/** How many cases a pasted text holds: parts with an empty line between, as Rust cuts them. */
export const countCases = (text: string) => text.split(/(?:\r\n|\r|\n)[^\S\r\n]*(?:\r\n|\r|\n)/u).filter((part) => part.trim()).length;

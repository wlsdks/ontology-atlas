import type { ChangedLine } from "./changed-lines";

/** `--git-code-line-h`. */
export const LINE_HEIGHT = 22;

/** Characters twice as wide as a letter: Hangul, kana, Han and full-width forms. */
const WIDE = /[ᄀ-ᇿ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/g;

/**
 * How high `lines` stand where a row holds `columns` letters. A close guess, for what is not laid out
 * yet: a line also breaks between words, which only laying it out can tell.
 */
export function linesHeight(lines: readonly ChangedLine[], columns: number, lineHeight = LINE_HEIGHT): number {
  let rows = 0;
  for (const line of lines) {
    let width = 0;
    for (const piece of line.pieces) width += piece.text.length + (piece.text.match(WIDE)?.length ?? 0);
    rows += Math.max(1, Math.ceil(width / Math.max(1, columns)));
  }
  return rows * lineHeight;
}

/**
 * Unicode's controls of direction, and every other control but the tab. Invisible, they reorder or hide
 * how a line reads, so code can show one thing and run another; each is drawn as its code point instead.
 */
const CONTROL = /(?!\t)[\p{Bidi_Control}\p{Cc}]/gu;

export type CodeLinePiece = { kind: "text"; text: string } | { kind: "control"; codePoint: string };

const codePointOf = (control: string) => `U+${control.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`;

/** `line` split into plain text and the controls in it, in order. O(line length). */
export function codeLinePieces(line: string): CodeLinePiece[] {
  const pieces: CodeLinePiece[] = [];
  let start = 0;
  for (const match of line.matchAll(CONTROL)) {
    if (match.index > start) pieces.push({ kind: "text", text: line.slice(start, match.index) });
    pieces.push({ kind: "control", codePoint: codePointOf(match[0]) });
    start = match.index + match[0].length;
  }
  if (start < line.length) pieces.push({ kind: "text", text: line.slice(start) });
  return pieces;
}

/** A file's name with its controls as code points, where only plain text can stand, such as a tooltip. */
export const plainFileName = (name: string): string => name.replace(CONTROL, codePointOf);

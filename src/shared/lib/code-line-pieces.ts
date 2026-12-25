/** Where a character that draws nothing does its work: an emoji's form and its joins, and a join within Arabic or after a mark. */
const AT_WORK = [
  String.raw`(?<=\p{Extended_Pictographic}\p{Emoji_Modifier}?)[\uFE0E\uFE0F]`,
  String.raw`(?<=[0-9#*])\uFE0F(?=\u20E3)`,
  String.raw`(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F])\u200D(?=\p{Extended_Pictographic})`,
  String.raw`(?<=[\p{Script=Arabic}\p{M}])(?<![\uFE00-\uFE0F])[\u200C\u200D]`,
].join("|");

/**
 * Unicode's controls of direction, every other control but the tab, and every character that draws
 * nothing. Unseen, they reorder or hide how a line reads, so code can show one thing and run another;
 * each is drawn as its code point instead.
 */
const CONTROL = new RegExp(String.raw`(?!\t|${AT_WORK})[\p{Bidi_Control}\p{Cc}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}\uFFF9-\uFFFB]`, "gu");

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

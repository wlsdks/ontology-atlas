/**
 * A character a connector's text may not hold, because the screen shows nothing for it or a blank:
 * control and format characters, the code points a renderer leaves out by default (the blank Hangul
 * fillers and variation selectors among them), the empty braille cell, the stand-in for an object that is
 * not there, and every space but U+0020. It is wider than
 * `HIDDEN_OR_CONTROL_CHARACTER` and stands apart, since that one decides what an agent may write. No
 * Rust code judges a connector's text, so this has no twin to keep equal.
 */
export const HIDDEN_IN_CONNECTOR_TEXT = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800\uFFFC]|(?! )\p{Z}/u;

const EACH = new RegExp(HIDDEN_IN_CONNECTOR_TEXT.source, 'gu');

/** `text` with a mark such as `⟦U+202E⟧` for each of them; a line break still breaks the line. */
export function markHidden(text: string): string {
  return text.replace(EACH, (hidden) =>
    `⟦U+${hidden.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}⟧${hidden === '\n' ? '\n' : ''}`);
}

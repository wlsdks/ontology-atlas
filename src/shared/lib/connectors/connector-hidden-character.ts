/**
 * A character a connector's text may not hold, because the screen shows nothing for it or a blank:
 * control and format characters, the code points a renderer leaves out by default (the blank Hangul
 * fillers and variation selectors among them) and the empty braille cell. It is wider than
 * `HIDDEN_OR_CONTROL_CHARACTER` and stands apart, since that one decides what an agent may write. No
 * Rust code judges a connector's text, so this has no twin to keep equal.
 */
export const HIDDEN_IN_CONNECTOR_TEXT = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029\u2800]/u;

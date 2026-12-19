/**
 * Repository text as Atlas hands it on, to the clipboard or an Ask draft: each entry on one line and
 * without the characters a reader cannot see (bidi controls, zero-width and other invisible or control
 * characters), which could hold words the person who pastes it never saw. O(length).
 */
export function visibleLine(text: string): string {
  return text.replace(/[\r\n\v\f\u0085\u2028\u2029]+/g, ' ').replace(/(?!\t)[\p{Cc}\p{Default_Ignorable_Code_Point}\uFFF9-\uFFFB]/gu, '');
}

/** Lines for the clipboard: each one visible, one a line. */
export function visibleLines(lines: readonly string[]): string {
  return lines.map(visibleLine).join('\n');
}

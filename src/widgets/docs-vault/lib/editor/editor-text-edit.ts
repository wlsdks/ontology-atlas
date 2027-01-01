import { bodyStartOffset } from '@/shared/lib/document-prose';

export interface TextEdit {
  content: string;
  /** Where the textarea selection lands after the edit. */
  selectionStart: number;
  selectionEnd: number;
}

/**
 * The blank line to write on when the text opens with a heading that has nothing under it yet, one
 * line below the heading where there is room; `null` when its section holds words.
 */
export function firstEmptySectionOffset(content: string, bodyStart: number): number | null {
  const opening = /^(#{1,6}) [^\n]*\n(\n+)(?:$|(#{1,6}) )/.exec(content.slice(bodyStart));
  // A title over deeper headings is not an empty section.
  if (!opening || (opening[3] ?? '').length > opening[1]!.length) return null;
  const underHeading = bodyStart + content.slice(bodyStart).indexOf('\n') + 1;
  return opening[2]!.length > 1 ? underHeading + 1 : underHeading;
}

/** Where the 1-based `line` starts and ends, its line break left out; the last line when it has fewer. */
export function lineRange(content: string, line: number): { start: number; end: number } {
  let start = 0;
  for (let at = 1; at < line; at += 1) {
    const next = content.indexOf('\n', start);
    if (next === -1) break;
    start = next + 1;
  }
  const end = content.indexOf('\n', start);
  return { start, end: end === -1 ? content.length : end };
}

/** Where a screen opens the editor: a line of the file, or the properties at its top, where one is missing. */
export type EditorOpening = number | 'fields';

/** The end of the last property, where another is added; the start of a file that holds none. */
export function fieldsEndOffset(content: string): number {
  const bodyStart = bodyStartOffset(content);
  return bodyStart === 0 || !content.startsWith('---') ? 0 : Math.max(content.lastIndexOf('\n---', bodyStart - 1), 0);
}

/** Wraps the selection (or the placeholder when nothing is selected) and selects the wrapped text. */
export function wrapSelectionEdit(
  content: string,
  start: number,
  end: number,
  wrapper: string,
  placeholder: string,
): TextEdit {
  const selected = content.slice(start, end) || placeholder;
  const selectionStart = start + wrapper.length;
  return {
    content: content.slice(0, start) + wrapper + selected + wrapper + content.slice(end),
    selectionStart,
    selectionEnd: selectionStart + selected.length,
  };
}

/** Puts `prefix` at the start of the caret's line and keeps the caret where the text it follows is. */
export function prefixLineEdit(content: string, caret: number, prefix: string): TextEdit {
  const lineStart = content.lastIndexOf('\n', caret - 1) + 1;
  return {
    content: content.slice(0, lineStart) + prefix + content.slice(lineStart),
    selectionStart: caret + prefix.length,
    selectionEnd: caret + prefix.length,
  };
}

/** Writes `[selection](url)` and selects `url` so the address is typed next. */
export function insertLinkEdit(
  content: string,
  start: number,
  end: number,
  fallbackText: string,
): TextEdit {
  const selected = content.slice(start, end);
  const body = `[${selected || fallbackText}](url)`;
  const urlStart = start + body.indexOf('(url)') + 1;
  return {
    content: content.slice(0, start) + body + content.slice(end),
    selectionStart: urlStart,
    selectionEnd: urlStart + 'url'.length,
  };
}

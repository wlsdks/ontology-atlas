import { useLayoutEffect, type RefObject } from 'react';

const isTextField = (field: Element | null): field is HTMLInputElement | HTMLTextAreaElement =>
  field instanceof HTMLTextAreaElement || (field instanceof HTMLInputElement && field.selectionStart !== null);

/**
 * Puts the caret after the words a field opens with and brings that end into view: a browser starts
 * such a field at its front, where the next words would land before the ones already written. Given as
 * the field's `ref` it runs once, as the field opens; a later focus keeps the caret where it stood.
 * A field that opens with its text selected, as a name to retype does, keeps the selection.
 */
export function caretAfterText(field: Element | null): void {
  if (!isTextField(field) || field.selectionStart !== field.selectionEnd) return;
  field.setSelectionRange(field.value.length, field.value.length);
  field.scrollTop = field.scrollHeight;
}

/** `caretAfterText` for a field whose ref is kept for something else. */
export function useCaretAfterText(fieldRef: RefObject<HTMLInputElement | HTMLTextAreaElement | null>): void {
  useLayoutEffect(() => caretAfterText(fieldRef.current), [fieldRef]);
}

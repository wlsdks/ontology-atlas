/** The text field the person writes in now, for a surface a key opened over it to give the keyboard back to. */
export function fieldBeingWritten(): HTMLElement | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return null;
  return active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement || active.isContentEditable ? active : null;
}

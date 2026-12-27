import type { MouseEvent } from 'react';

const PRESSED_FOR_ITSELF = 'a[href], button, input, select, summary, textarea, [role="button"], [role="combobox"], [role="menuitem"], [role="option"]';

/** A press on the message card beside its controls writes in its field, so the next keys are not the page's shortcuts. */
export function focusMessageField(event: MouseEvent<HTMLElement>): void {
  const { currentTarget: card, target } = event;
  if (event.button !== 0 || !(target instanceof Element) || !card.contains(target) || target.closest(PRESSED_FOR_ITSELF)) return;
  const field = card.querySelector<HTMLTextAreaElement>('[data-message-box] textarea:not(:disabled)');
  if (!field) return;
  // The press would else take the focus to the page again.
  event.preventDefault();
  field.focus({ preventScroll: true });
}

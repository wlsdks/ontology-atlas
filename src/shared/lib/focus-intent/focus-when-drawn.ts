/**
 * Runs `land` until it says focus has arrived, again on each change of the DOM under `within`: a panel
 * draws its message box after itself, and the box may refuse focus until it is enabled. The person's
 * next key or pointer press ends the wait, so focus never moves later than their own next action.
 * Returns a function that stops waiting.
 */
export function focusWhenDrawn(within: Element, land: () => boolean): () => void {
  if (land()) return () => {};
  const observer = new MutationObserver(() => {
    if (land()) stop();
  });
  function stop() {
    observer.disconnect();
    window.removeEventListener('keydown', stop, true);
    window.removeEventListener('pointerdown', stop, true);
  }
  observer.observe(within, {
    subtree: true, childList: true, attributes: true,
    attributeFilter: ['disabled', 'inert', 'hidden', 'class', 'style', 'data-state'],
  });
  window.addEventListener('keydown', stop, true);
  window.addEventListener('pointerdown', stop, true);
  return stop;
}

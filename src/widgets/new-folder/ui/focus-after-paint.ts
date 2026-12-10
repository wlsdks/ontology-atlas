/**
 * Focuses `element` once the frame that mounted it has painted, so the focus's forced style and
 * layout never share that frame. Input runs just before its frame's animation callbacks, so the
 * first callback still belongs to the click that mounted it: the focus waits for the second.
 *
 * A key pressed before then focuses `element` at once, in the capture phase, so the key's own
 * default action (Tab moving on, Enter, a letter) starts from it, exactly as with an immediate
 * focus. A pointer press before then cancels it: the person chose somewhere else. Returns the
 * cleanup, which cancels a focus not yet given.
 */
export function focusAfterPaint(element: HTMLElement | null, options: FocusOptions = {}): () => void {
  if (!element) return () => undefined;
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('pointerdown', stop, true);
  };
  const give = () => {
    stop();
    if (element.isConnected) element.focus(options);
  };
  function onKey() {
    give();
  }
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('pointerdown', stop, true);
  frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(give);
  });
  return stop;
}

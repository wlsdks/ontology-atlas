/**
 * Runs `callback` once the browser has painted the current frame; returns a cancel.
 * Serves work that must wait until something is on screen, such as a cover shown before heavy work
 * begins. Never use it to wait for React: state a change renders is in the DOM after its commit
 * (`useFocusIntent`, a layout effect). A hidden tab paints no frames, so the callback waits for it.
 */
export function afterPaint(callback: () => void): () => void {
  // Declared before either request: a stub that runs frames synchronously calls back inside the
  // first `requestAnimationFrame`, before an assignment from it would have happened.
  let cancelled = false;
  let frame = 0;
  frame = requestAnimationFrame(() => {
    if (cancelled) return;
    frame = requestAnimationFrame(() => {
      if (!cancelled) callback();
    });
  });
  return () => {
    cancelled = true;
    cancelAnimationFrame(frame);
  };
}

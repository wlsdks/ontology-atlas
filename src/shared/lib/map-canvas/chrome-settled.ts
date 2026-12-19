/**
 * Runs `callback` once every finite animation running on the page now has finished: the INDEX
 * folding, an inspector's entrance, a dock's width. Chrome that floats over the map moves by CSS
 * transitions and keyframes, so the map measures the room it leaves once they end, instead of
 * after a time that guesses their length. Endless animations (a pulse, a spinner) are not waited
 * for. Returns a cancel.
 *
 * `getAnimations()` brings styles up to date first, so a transition a change has just started is
 * among those waited for.
 */
export function whenChromeSettles(callback: () => void): () => void {
  let cancelled = false;
  const running = typeof document.getAnimations === 'function'
    ? document.getAnimations().filter((animation) => {
        if (animation.playState !== 'running') return false;
        const end = animation.effect?.getComputedTiming().endTime;
        return typeof end === 'number' && Number.isFinite(end);
      })
    : [];
  void Promise.allSettled(running.map((animation) => animation.finished)).then(() => {
    if (!cancelled) callback();
  });
  return () => {
    cancelled = true;
  };
}

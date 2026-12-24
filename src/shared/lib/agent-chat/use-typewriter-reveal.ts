import { useEffect, useMemo, useRef, useState } from 'react';

import { usePrefersReducedMotion } from '../render-timing/use-prefers-reduced-motion';
import { createFrameLoop } from '@/shared/lib/scheduling/frame-loop';

/** The reveal draws at most this often: each step parses the growing block of Markdown again, and a display of 120 Hz would ask for that 120 times a second. */
export const REVEAL_STEP_MS = 32;

/** Steps a burst is given to catch up (about 200 ms). The stride is recomputed at every step from what is still hidden, so a slow trickle comes out a character at a time and a large paste finishes in about this many steps. */
const CATCH_UP_STEPS = 7;

/**
 * Smooths the reveal of already-arrived text; the stride grows with the backlog so it never falls
 * behind. When `streaming` is false or reduced motion is set, the full text returns with no
 * animation, and so it does where nobody sees it (`seen` false, a panel put away). Splits by code
 * point so a Hangul syllable emerges whole.
 */
export function useTypewriterReveal(text: string, streaming: boolean, seen = true): string {
  const reducedMotion = usePrefersReducedMotion();
  const units = useMemo(() => Array.from(text), [text]);
  const total = units.length;
  const animate = streaming && seen && !reducedMotion;

  const [revealed, setRevealed] = useState(0);
  const revealedRef = useRef(0);
  const steppedAtRef = useRef(-Infinity);
  // What arrived unseen is not typed out again when the person comes back.
  if (streaming && !seen && revealed !== total) setRevealed(total);

  useEffect(() => {
    if (streaming && !seen) revealedRef.current = total;
    if (!animate || revealedRef.current >= total) return;
    const loop = createFrameLoop((now) => {
      const hidden = total - revealedRef.current;
      if (hidden <= 0) return false;
      if (now - steppedAtRef.current < REVEAL_STEP_MS) return true;
      steppedAtRef.current = now;
      // Recomputed at each step: what is left decides the pace, so a burst arriving mid-reveal
      // speeds the remainder up instead of queueing behind it.
      revealedRef.current = Math.min(total, revealedRef.current + Math.max(1, Math.ceil(hidden / CATCH_UP_STEPS)));
      setRevealed(revealedRef.current);
      return revealedRef.current < total;
    });
    loop.request();
    return loop.stop;
  }, [animate, seen, streaming, total]);

  // Not animating is decided in render, never by writing state from an effect — so a finished turn
  // paints its full text on the first frame rather than one frame later.
  if (!animate) return text;
  return units.slice(0, Math.min(revealed, total)).join('');
}

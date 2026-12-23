import { useEffect, useMemo, useRef } from 'react';

import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';

/** How long after an answer the next press waits, past a double click or a second Enter. */
const SETTLE_MS = 400;

export interface PressGuard {
  /** Whether a press now may answer: the pause since the last answer is over and its Enter is not held any more. */
  ready: () => boolean;
  /** An answer just ended, or the item under the person's hand was replaced. */
  settle: () => void;
}

/**
 * Keeps a press meant for one item from landing on the item that replaced it. After `settle`,
 * nothing answers for `SETTLE_MS` and, when Enter was held then, until that Enter comes up.
 */
export function usePressGuard(): PressGuard {
  const settled = useRef({ until: 0, byHeldEnter: false });
  const enterHeld = useRef(false);
  useEffect(() => {
    const release = () => {
      enterHeld.current = false;
    };
    const down = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || isImeComposing(event)) return;
      // A new press after Enter came up, not the held one repeating.
      if (!enterHeld.current && !event.repeat) settled.current.byHeldEnter = false;
      enterHeld.current = true;
    };
    // macOS sends no keyup for a key let go while Command is down (bugzilla.mozilla.org/1299553), so
    // Command coming up counts as Enter coming up; one held on repeats, and is held again.
    const up = (event: KeyboardEvent) => {
      if (event.key === 'Meta' || (event.key === 'Enter' && !isImeComposing(event))) release();
    };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    // A key let go in another window sends no keyup here.
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', release);
    };
  }, []);
  return useMemo(
    () => ({
      ready: () => !(settled.current.byHeldEnter && enterHeld.current) && Date.now() >= settled.current.until,
      settle: () => {
        settled.current = { until: Date.now() + SETTLE_MS, byHeldEnter: enterHeld.current };
      },
    }),
    [],
  );
}

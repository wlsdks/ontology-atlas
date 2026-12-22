import { useEffect, useMemo, useRef } from 'react';

import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';

/** How long after an answer the next press waits, past a double click or a second Enter. */
const SETTLE_MS = 400;

export interface PressGuard {
  /** Whether a press now may answer: the pause since the last answer is over and its Enter came up. */
  ready: () => boolean;
  /** An answer just ended, or the item under the person's hand was replaced. */
  settle: () => void;
}

/**
 * Keeps a press meant for one item from landing on the item that replaced it. After `settle`,
 * nothing answers for `SETTLE_MS` and, when Enter was held then, until that Enter comes up.
 */
export function usePressGuard(): PressGuard {
  const settled = useRef<{ until: number; enterUp: boolean }>({ until: 0, enterUp: true });
  const enterHeld = useRef(false);
  useEffect(() => {
    const release = () => {
      enterHeld.current = false;
      settled.current.enterUp = true;
    };
    const down = (event: KeyboardEvent) => {
      if (event.key === 'Enter' && !isImeComposing(event)) enterHeld.current = true;
    };
    const up = (event: KeyboardEvent) => {
      if (event.key === 'Enter' && !isImeComposing(event)) release();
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
      ready: () => settled.current.enterUp && Date.now() >= settled.current.until,
      settle: () => {
        settled.current = { until: Date.now() + SETTLE_MS, enterUp: !enterHeld.current };
      },
    }),
    [],
  );
}

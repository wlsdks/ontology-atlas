import { useCallback, useEffect, useState } from 'react';

import { HIS_OWN } from '@/features/moru';
import { holdFor } from '@/shared/lib/scheduling/delays';
import { MOTION } from '@/shared/motion/tokens';

/** The folders whose year came in since Atlas started. */
const arrived = new Set<string>();

/** As long as `app/styles/motion-year.css` takes: the oldest day sets out last. */
const ARRIVAL_MS = (MOTION.slow.duration + MOTION.settle.duration) * 1000;

/** Whether the year comes in now, once a session for each folder: its days light up from today back while they are read. Once it is told, a key, a press or the wheel ends it. */
export function useYearArrival(vaultPath: string, isTold: boolean): boolean {
  const [isArriving, setIsArriving] = useState(() => !arrived.has(vaultPath) && document.visibilityState !== 'hidden');
  const settle = useCallback(() => setIsArriving(false), []);
  useEffect(() => {
    if (isTold) arrived.add(vaultPath);
  }, [vaultPath, isTold]);
  useEffect(() => {
    if (!isArriving || !isTold) return;
    const end = (event: Event) => {
      const isOnHim = event.type === 'pointerdown' && event.target instanceof Element && event.target.closest(`[${HIS_OWN}]`) !== null;
      if (!isOnHim) settle();
    };
    const inputs = ['keydown', 'pointerdown', 'wheel'] as const;
    for (const input of inputs) window.addEventListener(input, end, { capture: true, passive: true });
    const cancel = holdFor(settle, ARRIVAL_MS);
    return () => {
      cancel();
      for (const input of inputs) window.removeEventListener(input, end, { capture: true });
    };
  }, [isArriving, isTold, settle]);
  return isArriving;
}

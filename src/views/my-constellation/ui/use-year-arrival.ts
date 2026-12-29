import { useCallback, useEffect, useLayoutEffect, useState, type RefObject } from 'react';

import { HIS_OWN, slideMsAt } from '@/features/moru';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION } from '@/shared/motion/tokens';

/** The folders whose year came in since Atlas started. */
const arrived = new Set<string>();

/** Once a session for each folder the weeks light up behind Moru, as he slides from `fromX` to `toX`. A key, a press or the wheel ends it. */
export function useYearArrival({ vaultPath, grid, fromX, toX, middleOf }: {
  vaultPath: string | null;
  grid: RefObject<HTMLElement | null>;
  fromX: () => number;
  toX: () => number;
  middleOf: (cell: HTMLElement) => number;
}) {
  const isStill = usePrefersReducedMotion();
  const [isArriving, setIsArriving] = useState(() => vaultPath !== null && !arrived.has(vaultPath) && !isStill && document.visibilityState !== 'hidden');
  const settle = useCallback(() => setIsArriving(false), []);
  useEffect(() => {
    if (vaultPath !== null) arrived.add(vaultPath);
  }, [vaultPath]);
  useLayoutEffect(() => {
    if (!isArriving) return;
    const start = fromX();
    const way = toX() - start;
    const rest = 'var(--color-growth-rest)';
    const lit = [...(grid.current?.querySelectorAll<HTMLElement>('[data-step]:not([data-step="0"])') ?? [])].flatMap((cell) => {
      if (typeof cell.animate !== 'function') return [];
      const share = way > 0 ? (middleOf(cell) - start) / way : 0;
      return [cell.animate({ backgroundColor: [rest, getComputedStyle(cell).backgroundColor] }, { duration: MOTION.fast.duration * 1000, delay: slideMsAt(share), fill: 'backwards' })];
    });
    const end = (event: Event) => {
      // He would leave from under the hand that presses him.
      const isOnHim = event.type === 'pointerdown' && event.target instanceof Element && event.target.closest(`[${HIS_OWN}]`) !== null;
      if (!isOnHim) settle();
    };
    const inputs = ['keydown', 'pointerdown', 'wheel'] as const;
    for (const input of inputs) window.addEventListener(input, end, { capture: true, passive: true });
    return () => {
      for (const input of inputs) window.removeEventListener(input, end, { capture: true });
      for (const animation of lit) animation.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the places are measured once, as he sets out
  }, [isArriving]);
  return { isArriving, settle };
}

import { useLayoutEffect, useRef, type RefObject } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION } from '@/shared/motion';

import type { TimeWindow } from '../../model/record';

/** Two readings: a longer way is another stretch of time, and not the same one gone on. */
const ONE_READING_MS = 12_000;

/** The drawing of `window`, `width` wide, goes left by what the time gained as a reading comes. */
export function useSlide<E extends HTMLElement>({ fromMs, toMs }: TimeWindow, width: number): RefObject<E | null> {
  const drawn = useRef<E>(null);
  const isStill = usePrefersReducedMotion();
  const before = useRef({ toMs, spanMs: toMs - fromMs, width });
  useLayoutEffect(() => {
    const last = before.current;
    const spanMs = toMs - fromMs;
    before.current = { toMs, spanMs, width };
    const gainedMs = toMs - last.toMs;
    if (isStill || last.width !== width || last.spanMs !== spanMs || gainedMs <= 0 || gainedMs > ONE_READING_MS) return;
    drawn.current?.animate?.([{ transform: `translateX(${(width * gainedMs) / spanMs}px)` }, { transform: 'none' }], { duration: MOTION.base.duration * 1000, easing: 'linear' });
  }, [fromMs, toMs, width, isStill]);
  return drawn;
}

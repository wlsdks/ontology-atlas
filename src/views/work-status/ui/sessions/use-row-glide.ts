import { useLayoutEffect, useRef, type RefObject } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION } from '@/shared/motion';

const GLIDE_ID = 'session-row-glide';
const GLIDE: KeyframeAnimationOptions = { duration: MOTION.settle.duration * 1000, easing: `cubic-bezier(${MOTION.settle.ease.join(', ')})`, id: GLIDE_ID };

/**
 * When `arrangement` changes, each `[data-glide]` row in `list` glides from where it is drawn, a
 * glide under way included, to its new place. O(rows) a render.
 */
export function useRowGlide(list: RefObject<HTMLElement | null>, arrangement: string): void {
  const reduced = usePrefersReducedMotion();
  const stood = useRef<{ arrangement: string; tops: ReadonlyMap<string, number> }>({ arrangement, tops: new Map() });
  useLayoutEffect(() => {
    const before = stood.current;
    const rows = [...(list.current?.querySelectorAll<HTMLElement>('[data-glide]') ?? [])];
    const tops = new Map(rows.map(row => [row.dataset.glide!, row.offsetTop]));
    stood.current = { arrangement, tops };
    if (reduced || before.arrangement === arrangement) return;
    for (const row of rows) {
      const from = before.tops.get(row.dataset.glide!);
      if (from === undefined || typeof row.animate !== 'function') continue;
      const running = row.getAnimations().find(animation => animation.id === GLIDE_ID);
      const underWay = running ? Number.parseFloat(getComputedStyle(row).translate.split(' ')[1] ?? '0') : 0;
      running?.cancel();
      const by = from + underWay - row.offsetTop;
      if (by !== 0) row.animate([{ translate: `0 ${by}px` }, { translate: '0 0' }], GLIDE);
    }
  });
}

import { useLayoutEffect, useRef, type RefObject } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION } from '@/shared/motion';

const GLIDE_ID = 'session-row-glide';
const GLIDE: KeyframeAnimationOptions = { duration: MOTION.settle.duration * 1000, easing: `cubic-bezier(${MOTION.settle.ease.join(', ')})`, id: GLIDE_ID };
/** Once the others have mostly made room. */
const ARRIVE_AFTER_MS = 200;
const ARRIVE_MS = ARRIVE_AFTER_MS + MOTION.fast.duration * 1000;
const ARRIVE: Keyframe[] = [{ opacity: 0 }, { opacity: 0, offset: ARRIVE_AFTER_MS / ARRIVE_MS }, { opacity: 1 }];

/** Where `row` stands in `list`; `offsetTop` alone is measured from the box around the row. */
function topIn(list: HTMLElement, row: HTMLElement): number {
  let top = row.offsetTop;
  for (let box = row.offsetParent; box instanceof HTMLElement && box !== list && list.contains(box); box = box.offsetParent) top += box.offsetTop;
  return top;
}

/**
 * When `arrangement` changes, each `[data-glide]` row in `list` glides from where it is drawn, a
 * glide under way included, to its new place. One whose `data-glide-group` is another now does not
 * cross the list: it fades in where it came to. With `acrossBoxes` a row may go from one box of the list to another. O(rows) a render.
 */
export function useRowGlide(list: RefObject<HTMLElement | null>, arrangement: string, { acrossBoxes = false }: { acrossBoxes?: boolean } = {}): void {
  const reduced = usePrefersReducedMotion();
  const stood = useRef<{ arrangement: string; rows: ReadonlyMap<string, { top: number; group: string | undefined }> }>({ arrangement, rows: new Map() });
  useLayoutEffect(() => {
    const before = stood.current;
    const topOf = (row: HTMLElement) => (acrossBoxes && list.current ? topIn(list.current, row) : row.offsetTop);
    const rows = [...(list.current?.querySelectorAll<HTMLElement>('[data-glide]') ?? [])];
    stood.current = { arrangement, rows: new Map(rows.map(row => [row.dataset.glide!, { top: topOf(row), group: row.dataset.glideGroup }])) };
    if (reduced || before.arrangement === arrangement) return;
    for (const row of rows) {
      const from = before.rows.get(row.dataset.glide!);
      if (from === undefined || typeof row.animate !== 'function') continue;
      if (from.group !== row.dataset.glideGroup) {
        row.animate(ARRIVE, ARRIVE_MS);
        continue;
      }
      const running = row.getAnimations().find(animation => animation.id === GLIDE_ID);
      const underWay = running ? Number.parseFloat(getComputedStyle(row).translate.split(' ')[1] ?? '0') : 0;
      running?.cancel();
      const by = from.top + underWay - topOf(row);
      if (by !== 0) row.animate([{ translate: `0 ${by}px` }, { translate: '0 0' }], GLIDE);
    }
  });
}

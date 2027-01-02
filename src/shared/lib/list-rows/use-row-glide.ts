import { useLayoutEffect, useRef, type RefObject } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION } from '@/shared/motion';
import { fadeAway } from '@/shared/motion/last-look';

const GLIDE_ID = 'session-row-glide';
const GLIDE: KeyframeAnimationOptions = { duration: MOTION.settle.duration * 1000, easing: `cubic-bezier(${MOTION.settle.ease.join(', ')})`, id: GLIDE_ID };
/** Once the others have mostly made room. */
const ARRIVE_AFTER_MS = 200;
const ARRIVE_MS = ARRIVE_AFTER_MS + MOTION.fast.duration * 1000;
const ARRIVE: Keyframe[] = [{ opacity: 0 }, { opacity: 0, offset: ARRIVE_AFTER_MS / ARRIVE_MS }, { opacity: 1 }];

/**
 * When `arrangement` changes, each `[data-glide]` row in `list` glides from where it is drawn, a
 * glide under way included, to its new place. One whose `data-glide-group` is another now does not
 * cross the list: it fades in where it came to. With `fades`, so does one that is new, and one that left
 * fades where it stood; `list` is then positioned. O(rows) a render.
 */
export function useRowGlide(list: RefObject<HTMLElement | null>, arrangement: string, { fades = false }: { fades?: boolean } = {}): void {
  const reduced = usePrefersReducedMotion();
  const stood = useRef<{ arrangement: string; rows: ReadonlyMap<string, { row: HTMLElement; top: number; group: string | undefined }> }>({ arrangement, rows: new Map() });
  useLayoutEffect(() => {
    const before = stood.current;
    const rows = [...(list.current?.querySelectorAll<HTMLElement>('[data-glide]') ?? [])];
    stood.current = { arrangement, rows: new Map(rows.map(row => [row.dataset.glide!, { row, top: row.offsetTop, group: row.dataset.glideGroup }])) };
    if (reduced || before.arrangement === arrangement) return;
    for (const row of rows) {
      const from = before.rows.get(row.dataset.glide!);
      if (typeof row.animate !== 'function' || (from === undefined && !fades)) continue;
      if (from === undefined || from.group !== row.dataset.glideGroup) {
        row.animate(ARRIVE, ARRIVE_MS);
        continue;
      }
      const running = row.getAnimations().find(animation => animation.id === GLIDE_ID);
      const underWay = running ? Number.parseFloat(getComputedStyle(row).translate.split(' ')[1] ?? '0') : 0;
      running?.cancel();
      const by = from.top + underWay - row.offsetTop;
      if (by !== 0) row.animate([{ translate: `0 ${by}px` }, { translate: '0 0' }], GLIDE);
    }
    if (!fades || list.current === null || typeof list.current.animate !== 'function') return;
    for (const [key, { row, top }] of before.rows) if (!row.isConnected && !stood.current.rows.has(key)) fadeAway(row, list.current, top);
  });
}

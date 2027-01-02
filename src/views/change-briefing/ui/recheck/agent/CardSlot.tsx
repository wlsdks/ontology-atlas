import { useLayoutEffect, useRef, type ReactNode } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION } from '@/shared/motion';
import { fadeAway } from '@/shared/motion/last-look';

const EASING = `cubic-bezier(${MOTION.settle.ease.join(', ')})`;
const ROOM: KeyframeAnimationOptions = { duration: MOTION.settle.duration * 1000, easing: EASING };
/** What stood there is gone before the next can be read. */
const ARRIVES: Keyframe[] = [{ opacity: 0 }, { opacity: 0, offset: MOTION.fast.duration / MOTION.slow.duration, easing: EASING }, { opacity: 1 }];
const ARRIVAL: KeyframeAnimationOptions = { duration: MOTION.slow.duration * 1000 };
const FADE: KeyframeAnimationOptions = { duration: MOTION.fast.duration * 1000 };

/**
 * The place above the questions: as `shows` changes, what stood there fades, the place takes the next
 * one's height from the height it has now, and the next one comes in. The height animates once a change.
 */
export function CardSlot({ shows, children }: { /** Names what stands there; `null` for nothing. */ shows: string | null; children: ReactNode }) {
  const reduced = usePrefersReducedMotion();
  const place = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const stood = useRef<{ shows: string | null; card: HTMLElement | null; heightPx: number; room: Animation | null }>({ shows, card: null, heightPx: 0, room: null });
  useLayoutEffect(() => {
    const before = stood.current;
    const now = { shows, card: card.current, heightPx: card.current?.offsetHeight ?? 0, room: before.room };
    stood.current = now;
    const slot = place.current;
    if (before.shows === shows || slot === null || typeof slot.animate !== 'function') return;
    if (reduced) {
      now.card?.animate([{ opacity: 0 }, { opacity: 1 }], FADE);
      return;
    }
    const fromPx = before.room?.playState === 'running' ? slot.getBoundingClientRect().height : before.heightPx;
    before.room?.cancel();
    now.room = slot.animate([{ height: `${fromPx}px`, overflow: 'clip' }, { height: `${now.heightPx}px`, overflow: 'clip' }], ROOM);
    now.card?.animate(ARRIVES, ARRIVAL);
    if (before.card) fadeAway(before.card, slot, 0);
  });
  return <div ref={place} className="relative">
    {shows === null ? null : <div key={shows} ref={card} className="px-1 pb-4">{children}</div>}
  </div>;
}

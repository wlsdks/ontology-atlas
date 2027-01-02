import { useLayoutEffect, useRef, type RefObject } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION } from '@/shared/motion';

import type { Slot } from '../../../model/work/side-by-side';
import type { PairForm } from '../panels/panels';

interface Stands {
  form: PairForm | null;
  /** The place at the left, or above. */
  first: Slot;
  keys: readonly [string | null, string | null];
}

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const timing = ({ duration, ease }: { duration: number; ease: readonly number[] }): KeyframeAnimationOptions => ({ duration: duration * 1000, easing: `cubic-bezier(${ease.join(', ')})` });
const FADE_IN = [{ opacity: 0 }, { opacity: 1 }];
const rectOf = (element: HTMLElement): Rect => ({ left: element.offsetLeft, top: element.offsetTop, width: element.offsetWidth, height: element.offsetHeight });
const insetFrom = (from: Rect, to: Rect): string => {
  const sides = [from.top - to.top, to.left + to.width - from.left - from.width, to.top + to.height - from.top - from.height, from.left - to.left];
  return `inset(${sides.map((px) => `${Math.max(0, px)}px`).join(' ')} round var(--radius-panel))`;
};

/** What the first terminal gives up stays dark until the other one covers it, so no ground flashes between them. */
function playGivenUp(root: HTMLElement, from: Rect, to: Rect, how: KeyframeAnimationOptions): Animation {
  const under = document.createElement('div');
  under.setAttribute('aria-hidden', 'true');
  Object.assign(under.style, { position: 'absolute', zIndex: '-1', background: 'var(--terminal-ground)', borderRadius: 'var(--radius-panel)', left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
  root.prepend(under);
  const animation = under.animate([{ clipPath: 'inset(0px round var(--radius-panel))' }, { clipPath: insetFrom(to, from) }], how);
  animation.onfinish = () => under.remove();
  animation.oncancel = () => under.remove();
  return animation;
}

/**
 * How the sides come, leave and change places. Only transform, clip and opacity move: every terminal has its new size
 * from the first frame, so no program draws itself again on the way. A key or a press ends it at once.
 */
export function useSidesMotion(box: RefObject<HTMLElement | null>, { form, first, keys }: Stands): void {
  const isReduced = usePrefersReducedMotion();
  const before = useRef<Stands | null>(null);
  const rects = useRef(new Map<Slot, Rect>());
  const running = useRef<Animation[]>([]);

  useLayoutEffect(() => {
    const root = box.current;
    if (!root) return;
    const was = before.current;
    before.current = { form, first, keys };
    const paneOf = (slot: Slot) => root.querySelector<HTMLElement>(`:scope > [data-work-side="${slot}"]:not([inert])`);
    const old = rects.current;
    const now = new Map(([0, 1] as const).flatMap((slot) => {
      const pane = paneOf(slot);
      return pane ? [[slot, rectOf(pane)] as const] : [];
    }));
    rects.current = now;
    if (!was || typeof root.animate !== 'function') return;
    const play = (element: HTMLElement | null, frames: Keyframe[], how: KeyframeAnimationOptions) => {
      if (element) running.current.push(element.animate(frames, how));
    };
    const isNewPair = was.form === null && form !== null;
    const isOver = was.form !== null && form === null;
    const isSwapped = was.form !== null && form === was.form && first !== was.first && was.keys.every((key, slot) => key === keys[slot]);
    if (!isNewPair && !isOver && !isSwapped) {
      if (form === null) return;
      for (const slot of [0, 1] as const) {
        if (keys[slot] !== was.keys[slot]) play((paneOf(slot)?.firstElementChild ?? null) as HTMLElement | null, FADE_IN, timing(MOTION.fast));
      }
      return;
    }
    for (const animation of running.current) animation.finish();
    running.current = [];
    for (const [slot, rect] of now) {
      const stood = old.get(slot);
      if (isReduced) {
        if (!stood || isSwapped) play(paneOf(slot), FADE_IN, timing(MOTION.fast));
      } else if (isNewPair && !stood) {
        const isAfter = slot !== first;
        const [x, y] = form === 'beside' ? [isAfter ? root.clientWidth - rect.left : -rect.left - rect.width, 0] : [0, isAfter ? root.clientHeight - rect.top : -rect.top - rect.height];
        play(paneOf(slot), [{ translate: `${x}px ${y}px` }, { translate: '0 0' }], timing(MOTION.base));
      } else if (isNewPair && stood) {
        running.current.push(playGivenUp(root, stood, rect, timing(MOTION.base)));
      } else if (isOver && stood) {
        play(paneOf(slot), [{ clipPath: insetFrom(stood, rect) }, { clipPath: 'inset(0px round var(--radius-panel))' }], timing(MOTION.base));
      } else if (isSwapped && stood) {
        play(paneOf(slot), [{ translate: `${stood.left - rect.left}px ${stood.top - rect.top}px` }, { translate: '0 0' }], timing(MOTION.settle));
      }
    }
  });

  useLayoutEffect(() => {
    const settle = () => {
      for (const animation of running.current) animation.finish();
      running.current = [];
    };
    const root = box.current;
    if (!root) return undefined;
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      for (const pane of root.querySelectorAll<HTMLElement>(':scope > [data-work-side]:not([inert])')) rects.current.set(Number(pane.dataset.workSide) as Slot, rectOf(pane));
    });
    observer?.observe(root);
    window.addEventListener('keydown', settle, true);
    window.addEventListener('pointerdown', settle, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener('keydown', settle, true);
      window.removeEventListener('pointerdown', settle, true);
    };
  }, [box]);
}

import { useLayoutEffect, useRef, type RefObject } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION } from '@/shared/motion';

const GLIDE_ID = 'session-row-glide';
const GLIDE: KeyframeAnimationOptions = { duration: MOTION.settle.duration * 1000, easing: `cubic-bezier(${MOTION.settle.ease.join(', ')})`, id: GLIDE_ID };
/** Once the others have mostly made room. */
const ARRIVE_AFTER_MS = 200;
const ARRIVE_MS = ARRIVE_AFTER_MS + MOTION.fast.duration * 1000;
/** Of the way; then it is over nothing of another's. */
const LIFTED_FOR = 0.85;
const ARRIVE: Keyframe[] = [{ opacity: 0 }, { opacity: 0, offset: ARRIVE_AFTER_MS / ARRIVE_MS }, { opacity: 1 }];

/** Where `row` stands in `list`; `offsetTop` alone is measured from the box around the row. */
function topIn(list: HTMLElement, row: HTMLElement): number {
  let top = row.offsetTop;
  for (let box = row.offsetParent; box instanceof HTMLElement && box !== list && list.contains(box); box = box.offsetParent) top += box.offsetTop;
  return top;
}

interface Stood {
  arrangement: string;
  rows: ReadonlyMap<string, { top: number; group: string | undefined; box: HTMLElement | null; height: number }>;
  boxes: ReadonlyMap<string, { top: number; bottom: number }>;
}

/** A row that goes from one box to another over what lies between: a card of its old height that grows into its new place. */
function liftRow(row: HTMLElement, byTop: number, fromHeight: number, ground: string): void {
  const cut = Math.max(0, (row.offsetHeight - fromHeight) / 2);
  // Its middle goes from where its middle was, since what it holds stands in the middle.
  const by = byTop + (fromHeight - row.offsetHeight) / 2;
  const card = { zIndex: 2, backgroundColor: ground };
  row.animate([
    { translate: `0 ${by}px`, clipPath: `inset(${cut}px 5px round 12px)`, ...card },
    { ...card, offset: LIFTED_FOR },
    { translate: '0 0', clipPath: 'inset(0px 5px round 12px)', zIndex: 2, backgroundColor: 'transparent' },
  ], GLIDE);
}

/** Lets the ground of a `[data-glide-box]`, its `::before`, grow or shrink with its rows, so that none hangs out of it. */
function glideGround(box: HTMLElement, from: { top: number; bottom: number } | undefined, to: { top: number; bottom: number }, isLast: boolean): void {
  if (from === undefined) return void box.animate(ARRIVE, { duration: ARRIVE_MS, pseudoElement: '::before' });
  const running = box.getAnimations({ subtree: true }).find(animation => animation.id === GLIDE_ID && animation.effect instanceof KeyframeEffect && animation.effect.target === box);
  const now = running ? getComputedStyle(box, '::before') : null;
  const top = from.top + Number.parseFloat(now?.top ?? '0') - to.top;
  const bottom = to.bottom - from.bottom + Number.parseFloat(now?.bottom ?? '0');
  running?.cancel();
  // The ground of the last box goes on to the foot of the list: a shorter one would leave a gap there.
  const inset = { top: `${top}px`, bottom: `${isLast ? Math.min(0, bottom) : bottom}px` };
  if (top !== 0 || bottom !== 0) box.animate([inset, { top: '0px', bottom: '0px' }], { ...GLIDE, pseudoElement: '::before' });
}

/**
 * When `arrangement` changes, each `[data-glide]` row in `list` glides from where it is drawn, a
 * glide under way included, to its new place. One whose `data-glide-group` is another now does not
 * cross the list: it fades in where it came to. With `acrossBoxes`, the colour of a lifted row, one may go from a box of the list to another,
 * over what lies between, and the grounds and the `[data-glide-strip]` names of the boxes go along. O(rows) a render.
 */
export function useRowGlide(list: RefObject<HTMLElement | null>, arrangement: string, { acrossBoxes }: { acrossBoxes?: string } = {}): void {
  const reduced = usePrefersReducedMotion();
  const stood = useRef<Stood>({ arrangement, rows: new Map(), boxes: new Map() });
  useLayoutEffect(() => {
    const before = stood.current;
    const topOf = (row: HTMLElement) => (acrossBoxes && list.current ? topIn(list.current, row) : row.offsetTop);
    const all = (selector: string) => [...(list.current?.querySelectorAll<HTMLElement>(selector) ?? [])];
    const rows = all(acrossBoxes ? '[data-glide], [data-glide-strip]' : '[data-glide]');
    const keyOf = (row: HTMLElement) => row.dataset.glide ?? `strip:${row.dataset.glideStrip}`;
    const boxes = (acrossBoxes ? all('[data-glide-box]') : []).map(box => ({ box, at: { top: topOf(box), bottom: topOf(box) + box.offsetHeight } }));
    stood.current = {
      arrangement,
      rows: new Map(rows.map(row => [keyOf(row), { top: topOf(row), group: row.dataset.glideGroup, box: row.parentElement, height: row.offsetHeight }])),
      boxes: new Map(boxes.map(({ box, at }) => [box.dataset.glideBox!, at])),
    };
    if (reduced || before.arrangement === arrangement) return;
    for (const [index, { box, at }] of boxes.entries()) if (typeof box.animate === 'function') glideGround(box, before.boxes.get(box.dataset.glideBox!), at, index === boxes.length - 1);
    for (const row of rows) {
      const from = before.rows.get(keyOf(row));
      if (typeof row.animate !== 'function') continue;
      if (from === undefined) {
        if (row.dataset.glideStrip !== undefined) row.animate(ARRIVE, ARRIVE_MS);
        continue;
      }
      if (from.group !== row.dataset.glideGroup) {
        row.animate(ARRIVE, ARRIVE_MS);
        continue;
      }
      const running = row.getAnimations().find(animation => animation.id === GLIDE_ID);
      const underWay = running ? Number.parseFloat(getComputedStyle(row).translate.split(' ')[1] ?? '0') : 0;
      running?.cancel();
      const by = from.top + underWay - topOf(row);
      if (acrossBoxes && from.box !== row.parentElement) liftRow(row, by, from.height, acrossBoxes);
      else if (by !== 0) row.animate([{ translate: `0 ${by}px` }, { translate: '0 0' }], GLIDE);
    }
  });
}

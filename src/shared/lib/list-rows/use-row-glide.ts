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

interface Shown {
  element: HTMLElement;
  top: number;
  height: number;
}

interface Stood {
  arrangement: string;
  rows: ReadonlyMap<string, Shown & { inBox: number; group: string | undefined; box: HTMLElement | null }>;
  boxes: ReadonlyMap<string, Shown & { bottom: number }>;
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

/** What React took away fades out at `top` in `within`, as a picture that nobody can reach. */
function fadeOut({ element, top, height }: Shown, within: HTMLElement): void {
  const picture = element.cloneNode(true) as HTMLElement;
  for (const part of [picture, ...picture.querySelectorAll<HTMLElement>('*')]) for (const name of Object.keys(part.dataset)) if (name === 'testid' || name.startsWith('glide')) delete part.dataset[name];
  Object.assign(picture.style, { position: 'absolute', insetInline: '0', top: `${top}px`, height: `${height}px`, maxHeight: 'none' });
  picture.inert = true;
  picture.ariaHidden = 'true';
  // First, so that what glides into its place passes over it.
  within.prepend(picture);
  const fade = picture.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MOTION.fast.duration * 1000, fill: 'forwards' });
  fade.onfinish = fade.oncancel = () => picture.remove();
}

/** Fades out the boxes, names and rows that are there no more; `groups` are those of the rows that are. */
function leaveBehind(before: Stood, groups: ReadonlyMap<string, string | undefined>, list: HTMLElement | null): void {
  const leave = (gone: Shown, within: HTMLElement | null) => {
    if (within?.isConnected && !gone.element.isConnected && typeof gone.element.animate === 'function') fadeOut(gone, within);
  };
  for (const [key, gone] of before.rows) {
    if (gone.element.dataset.glideStrip !== undefined) leave(gone, list);
    else if (!groups.has(key) || groups.get(key) !== gone.group) leave({ ...gone, top: gone.inBox }, gone.box);
    // It glides to another box, so the picture of its old one does not show it as well.
    else if (!gone.element.isConnected) gone.element.style.visibility = 'hidden';
  }
  for (const gone of before.boxes.values()) leave(gone, list);
}

/** Lets the ground of a `[data-glide-box]`, its `::before`, grow or shrink with its rows, so that none hangs out of it. */
function glideGround(box: HTMLElement, from: { top: number; bottom: number } | undefined, to: { top: number; bottom: number }, isLast: boolean): void {
  // Its rows arrive by themselves; what has none arrives whole.
  if (from === undefined) return void box.animate(ARRIVE, { duration: ARRIVE_MS, pseudoElement: box.querySelector('[data-glide]') ? '::before' : null });
  const running = box.getAnimations({ subtree: true }).find(animation => animation.id === GLIDE_ID && animation.effect instanceof KeyframeEffect && animation.effect.target === box);
  if (running && from.top === to.top && from.bottom === to.bottom) return;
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
 * cross the list: it fades in where it came to. With `acrossBoxes`, the colour of a lifted row, one
 * may go from a box of the list, which is positioned, to another, over what lies between. The grounds
 * and the `[data-glide-strip]` names of the boxes go along, and what is gone fades out where it stood.
 * O(rows) a render.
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
      rows: new Map(rows.map(row => [keyOf(row), { element: row, top: topOf(row), height: row.offsetHeight, inBox: row.offsetTop, group: row.dataset.glideGroup, box: row.parentElement }])),
      boxes: new Map(boxes.map(({ box, at }) => [box.dataset.glideBox!, { element: box, height: box.offsetHeight, ...at }])),
    };
    if (reduced || before.arrangement === arrangement) return;
    for (const [index, { box, at }] of boxes.entries()) if (typeof box.animate === 'function') glideGround(box, before.boxes.get(box.dataset.glideBox!), at, index === boxes.length - 1);
    if (acrossBoxes) leaveBehind(before, new Map(rows.map(row => [keyOf(row), row.dataset.glideGroup])), list.current);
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
      if (running && from.top === topOf(row) && from.box === row.parentElement) continue;
      const underWay = running ? Number.parseFloat(getComputedStyle(row).translate.split(' ')[1] ?? '0') : 0;
      running?.cancel();
      const by = from.top + underWay - topOf(row);
      if (acrossBoxes && from.box !== row.parentElement) liftRow(row, by, from.height, acrossBoxes);
      else if (by !== 0) row.animate([{ translate: `0 ${by}px` }, { translate: '0 0' }], GLIDE);
    }
  });
}

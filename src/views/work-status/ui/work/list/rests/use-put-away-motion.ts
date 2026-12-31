import { useLayoutEffect, type RefObject } from 'react';

import { MOTION } from '@/shared/motion';

import type { PutAway } from './put-away-state';

const easingOf = ({ ease }: { ease: readonly number[] }) => `cubic-bezier(${ease.join(', ')})`;
const LOWERS_MS = MOTION.settle.duration * 1000;
const LEAVES_MS = LOWERS_MS + MOTION.slow.duration * 1000;
/** Where the row is as low as those in the line, and sets off. */
const SETS_OFF = LOWERS_MS / LEAVES_MS;
/** The plate is gone by the time it lands. */
const LANDS = 1 - (1 - SETS_OFF) / 4;
const LEAVES: KeyframeAnimationOptions = { duration: LEAVES_MS, fill: 'forwards' };
const FADES: KeyframeAnimationOptions = { duration: MOTION.fast.duration * 1000, fill: 'forwards' };
const SHUTS: KeyframeAnimationOptions = { duration: MOTION.settle.duration * 1000, easing: easingOf(MOTION.settle), fill: 'forwards' };
const EASING = easingOf(MOTION.slow);
/** What a row in full has around and between its lines more than a low one. */
const FULL_ROW = { padding: '7px', gap: '2px', mark: '19px' };
const LOW_ROW = { padding: '4px', gap: '0px', mark: '0px' };

/** How far a project's line comes down beside its last row (`Stem`). */
const ENDS_AT_BRANCH = '6px';

const lateFrom = (from: Keyframe, to: Keyframe): Keyframe[] => [{ ...from, offset: 0 }, { ...from, offset: SETS_OFF, easing: EASING }, { ...to, offset: 1 }];

/** A part that takes room: the frames between none of it and the whole, and how much it takes. */
function roomOf(element: HTMLElement): { shut: Keyframe; open: Keyframe; takes: number } {
  if (element.dataset.room === 'ground') {
    const { backgroundColor, marginBottom } = getComputedStyle(element);
    return { shut: { backgroundColor: 'transparent', marginBottom: '0px' }, open: { backgroundColor, marginBottom }, takes: Number.parseFloat(marginBottom) };
  }
  return { shut: { height: '0px' }, open: { height: `${element.offsetHeight}px` }, takes: element.offsetHeight };
}

/**
 * Draws a move into the line: the row gets as low as those in the line and travels there while its place closes and
 * the line opens for it, and later the line shuts again. The page holds the end of each phase already, so what is cut
 * short stands where it belongs. Heights change once for each move. O(moved rows).
 */
export function usePutAwayMotion(list: RefObject<HTMLElement | null>, move: PutAway['move']): void {
  const phase = move?.phase ?? null;
  const keys = move?.keys.join('\n') ?? '';
  useLayoutEffect(() => {
    const pane = list.current;
    if (!pane || phase === null || phase === 'shown' || typeof pane.animate !== 'function') return;
    const playing: Animation[] = [];
    const play = (element: Element, frames: Keyframe[], how: KeyframeAnimationOptions) => void playing.push(element.animate(frames, how));
    const rooms = [...pane.querySelectorAll<HTMLElement>(`[data-room][data-moves="${phase}"]`)].map((element) => ({ element, ...roomOf(element) }));
    if (phase === 'shuts') {
      rooms.forEach(({ element, shut, open }) => play(element, [open, shut], SHUTS));
      return () => playing.forEach((animation) => animation.cancel());
    }
    const paneTop = pane.getBoundingClientRect().top - pane.scrollTop;
    const topOf = (element: HTMLElement) => element.getBoundingClientRect().top - paneTop;
    const moved = keys.split('\n').flatMap((key) => {
      const name = CSS.escape(key);
      const row = pane.querySelector<HTMLElement>(`[data-glide="${name}"]`);
      const target = pane.querySelector<HTMLElement>(`[data-rest-row="${name}"]`);
      return row && target ? [{ row, target, top: topOf(row), height: row.offsetHeight, under: Number.parseFloat(getComputedStyle(row).marginBottom) || 0, targetTop: topOf(target), low: target.offsetHeight }] : [];
    });
    const plates = moved.map(({ target, top, targetTop }) => {
      // Every place above the target closes, and the line has opened already where it was measured.
      const landsAt = targetTop - moved.reduce((sum, other) => sum + (other.top < targetTop ? other.height + other.under : 0), 0);
      // The rows over it that leave too get lower first, in this project and in those above.
      const lifts = moved.reduce((sum, other) => sum + (other.top < top ? other.height - other.low : 0), 0);
      const startsAt = top - rooms.reduce((sum, { element, takes }) => sum + (topOf(element) < top ? takes : 0), 0);
      return { ...plateOf(target, startsAt, pane), by: landsAt - startsAt, lifts };
    });
    for (const { row, height, low, under } of moved) {
      play(row, [{ height: `${height}px`, easing: EASING }, { height: `${low}px`, offset: SETS_OFF, easing: EASING }, { height: '0px' }], LEAVES);
      if (under > 0) play(row, lateFrom({ marginBottom: `${under}px` }, { marginBottom: '0px' }), LEAVES);
      play(row.querySelector('[data-row-button]')!, [{ opacity: 1 }, { opacity: 0 }], FADES);
      const branch = row.querySelector('[data-stem] svg');
      if (branch) play(branch, lateFrom({ opacity: 1 }, { opacity: 0 }), LEAVES);
    }
    rooms.forEach(({ element, shut, open }) => play(element, lateFrom(shut, open), LEAVES));
    for (const { plate, row, by, lifts } of plates) {
      // Only once the full row is gone: two texts a few pixels apart read as one that is doubled.
      play(plate, [{ opacity: 0 }, { opacity: 1 }], { ...FADES, delay: MOTION.fast.duration * 1000, fill: 'both' });
      play(plate, [{ translate: '0 0', easing: EASING }, { translate: `0 ${-lifts}px`, offset: SETS_OFF, easing: EASING }, { translate: `0 ${by}px` }], LEAVES);
      play(plate, [{ backgroundColor: 'transparent' }, { backgroundColor: 'var(--color-raised)', offset: SETS_OFF }, { backgroundColor: 'var(--color-raised)', offset: LANDS }, { backgroundColor: 'transparent' }], LEAVES);
      play(row, [{ paddingBlock: FULL_ROW.padding, rowGap: FULL_ROW.gap }, { paddingBlock: LOW_ROW.padding, rowGap: LOW_ROW.gap }], { duration: LOWERS_MS, easing: EASING, fill: 'forwards' });
      const second = row.querySelector('[data-second-line]');
      if (second) play(second, [{ paddingLeft: FULL_ROW.mark }, { paddingLeft: LOW_ROW.mark }], { duration: LOWERS_MS, easing: EASING, fill: 'forwards' });
    }
    for (const line of pane.querySelectorAll('[data-arrives]')) {
      const [down, branch] = line.querySelector('[data-stem="worktree"]')?.children ?? [];
      for (const part of [down, branch]) if (part) play(part, lateFrom({ opacity: 0 }, { opacity: 1 }), LEAVES);
      // The row before it was the last, and its line down now goes on.
      const last = line.previousElementSibling as HTMLElement | null;
      const goesOn = last?.querySelector('[data-stem="worktree"]')?.firstElementChild;
      if (last && goesOn) play(goesOn, lateFrom({ clipPath: `inset(0 0 calc(100% - ${ENDS_AT_BRANCH}) 0)` }, { clipPath: 'inset(0)' }), LEAVES);
    }
    moved.forEach(({ target }) => play(target.firstElementChild!, [{ opacity: 0 }, { opacity: 0 }], LEAVES));
    return () => {
      playing.forEach((animation) => animation.cancel());
      plates.forEach(({ plate }) => plate.remove());
    };
  }, [list, phase, keys]);
}

/** A picture of the low row over the list, which passes the rows between. */
function plateOf(target: HTMLElement, top: number, pane: HTMLElement): { plate: HTMLElement; row: HTMLElement } {
  const plate = document.createElement('div');
  const row = target.firstElementChild!.cloneNode(true) as HTMLElement;
  for (const name of ['data-testid', 'data-row-button', 'title']) row.removeAttribute(name);
  plate.append(row);
  plate.setAttribute('aria-hidden', 'true');
  plate.dataset.putAwayPlate = '';
  plate.inert = true;
  plate.className = 'pointer-events-none absolute z-1 rounded-card';
  const { left, width } = target.getBoundingClientRect();
  Object.assign(plate.style, { top: `${top}px`, left: `${left - pane.getBoundingClientRect().left}px`, width: `${width}px` });
  pane.append(plate);
  return { plate, row };
}

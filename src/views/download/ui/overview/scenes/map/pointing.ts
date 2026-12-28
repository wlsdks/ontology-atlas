import { clamp, smooth } from '../../../../lib/scene/easing';
import { createFrameLoop } from '@/shared/lib/scheduling/frame-loop';
import { SETTLED, type Focus } from './lighting';

const LEAVES_MS = 220;
/** A press this old has nothing left to play. */
const LONG_AGO = 60;

interface Pressed {
  domain: number;
  at: number;
  left: number | null;
}

/**
 * The visitor's own presses on the resting map: the domain that was lit goes out while the next one
 * lights. `paint` draws the map with what is lit now, and `rested` is told once nothing moves.
 */
export function makePointing(first: number, paint: (focused: readonly Focus[]) => void, rested: () => void) {
  let presses: Pressed[] = [];
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)');

  const focusedAt = (now: number): Focus[] =>
    presses.map(({ domain, at, left }) => ({ domain, since: (now - at) / 1000, strength: left === null ? 1 : 1 - smooth(clamp((now - left) / LEAVES_MS)) }));

  const frames = createFrameLoop((now) => {
    presses = presses.filter(({ left }) => left === null || now - left < LEAVES_MS);
    const focused = focusedAt(now);
    paint(focused);
    const moves = presses.length > 1 || focused.some(({ since }) => since < SETTLED);
    if (!moves) rested();
    return moves;
  });

  return {
    press(domain: number) {
      const now = performance.now();
      const lit = presses.find(({ left }) => left === null)?.domain ?? first;
      if (lit === domain) return;
      const before = presses.length ? presses : [{ domain: first, at: now - LONG_AGO * 1000, left: null }];
      if (still?.matches) presses = [{ domain, at: now - LONG_AGO * 1000, left: null }];
      else presses = [...before.map((press) => ({ ...press, left: press.left ?? now })), { domain, at: now, left: null }];
      frames.request();
    },
    /** What is lit now, or nothing while the visitor has pressed nothing. */
    focused: (): readonly Focus[] => focusedAt(performance.now()),
    reset() {
      frames.cancel();
      presses = [];
    },
    stop: () => frames.stop(),
  };
}

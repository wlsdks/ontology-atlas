import { afterRest, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { createFrameLoop } from '@/shared/lib/scheduling/frame-loop';
import { follow } from '../../lib/phone/story';
import { clamp } from '../../lib/scene/easing';
import { scrollerOf } from '../../lib/scroller-of';

const LONGEST_STEP_MS = 50;
/** A finger lies still between two pushes for less than this. */
const RESTS_AFTER_MS = 140;
/** With the finger, a moment behind it; alone, as slowly as something that settles. */
const WITH_FINGER_MS = 40;
const ALONE_MS = 120;

export interface ScrollFollower {
  /** Asks for a frame: something besides the scroll changed. */
  request(): void;
  stop(): void;
}

/**
 * Draws a tall section's way past the screen, from 0 to 1, as the page scrolls: a frame only while
 * something moves. `draw` answers whether it needs another frame of its own. `settle` says where the
 * picture goes on to once the page has come to rest from a push down or up it; the page itself is never moved.
 */
export function followScroll(section: HTMLElement, { draw, settle }: { draw(at: number, elapsedMs: number): boolean; settle?: (at: number, isForward: boolean) => number }): ScrollFollower {
  const scroller = scrollerOf(section) ?? document.documentElement;
  const place = () => {
    const { top, height } = section.getBoundingClientRect();
    return clamp((scroller.getBoundingClientRect().top - top) / Math.max(1, height - scroller.clientHeight));
  };
  let isResting = true;
  let cancelRest: CancelDelay = () => {};
  let isForward = true;
  let lastTop = scroller.scrollTop;
  const wanted = () => (settle && isResting ? settle(place(), isForward) : place());
  let at = wanted();
  let last: number | null = null;
  const frames = createFrameLoop((now) => {
    const elapsed = last === null ? 16 : Math.min(LONGEST_STEP_MS, now - last);
    const to = wanted();
    at = follow(at, to, elapsed, settle && isResting ? ALONE_MS : WITH_FINGER_MS);
    const goesOn = draw(at, elapsed) || at !== to;
    last = goesOn ? now : null;
    return goesOn;
  });
  const move = () => {
    if (scroller.scrollTop !== lastTop) isForward = scroller.scrollTop > lastTop;
    lastTop = scroller.scrollTop;
    isResting = false;
    cancelRest();
    cancelRest = afterRest(() => {
      isResting = true;
      frames.request();
    }, RESTS_AFTER_MS);
    frames.request();
  };
  scroller.addEventListener('scroll', move, { passive: true });
  frames.request();
  return {
    request: () => frames.request(),
    stop() {
      cancelRest();
      frames.stop();
      scroller.removeEventListener('scroll', move);
    },
  };
}

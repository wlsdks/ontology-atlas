import { afterRest, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { createFrameLoop } from '@/shared/lib/scheduling/frame-loop';
import { follow } from '../../lib/phone/story';
import { clamp, mix } from '../../lib/scene/easing';
import { scrollerOf } from '@/shared/lib/scroller-of';

const LONGEST_STEP_MS = 50;
/** A finger lies still between two pushes for less than this. */
const RESTS_AFTER_MS = 140;
/** With the finger, a moment behind it; alone, as slowly as something that settles, and as slowly back to a finger that comes again. */
const WITH_FINGER_MS = 40;
const ALONE_MS = 120;
const TAKES_UP_MS = 260;
/** A finger that lifts slips back a little; that is no turn. */
const TURNS_AFTER_PX = 12;

export interface ScrollFollower {
  /** Asks for a frame: something besides the scroll changed. */
  request(): void;
  stop(): void;
}

/**
 * Draws a tall section's way past the screen, from 0 to 1, as the page scrolls: a frame only while
 * something moves. `draw` answers whether it needs another frame of its own. `settle` says where the
 * picture goes on to once the finger is off the glass and the page has come to rest from a push down or up it; the page
 * itself is never moved.
 */
export function followScroll(section: HTMLElement, { draw, settle }: { draw(at: number, elapsedMs: number): boolean; settle?: (at: number, isForward: boolean) => number }): ScrollFollower {
  const scroller = scrollerOf(section) ?? document.documentElement;
  const place = () => {
    const { top, height } = section.getBoundingClientRect();
    return clamp((scroller.getBoundingClientRect().top - top) / Math.max(1, height - scroller.clientHeight));
  };
  let isResting = true;
  let isTouched = false;
  /** When the finger took up a picture that had gone on without it. */
  let takenUpAt = -Infinity;
  let cancelRest: CancelDelay = () => {};
  let isForward = true;
  /** The place the page last went to before it turned, if it did. */
  let farthestTop = scroller.scrollTop;
  const wanted = () => (settle && isResting ? settle(place(), isForward) : place());
  let at = wanted();
  let last: number | null = null;
  const frames = createFrameLoop((now) => {
    const elapsed = last === null ? 16 : Math.min(LONGEST_STEP_MS, now - last);
    const to = wanted();
    at = follow(at, to, elapsed, settle && isResting ? ALONE_MS : mix(ALONE_MS, WITH_FINGER_MS, clamp((now - takenUpAt) / TAKES_UP_MS)));
    const goesOn = draw(at, elapsed) || at !== to;
    last = goesOn ? now : null;
    return goesOn;
  });
  const restSoon = () => {
    cancelRest();
    if (isTouched) return;
    cancelRest = afterRest(() => {
      isResting = true;
      frames.request();
    }, RESTS_AFTER_MS);
  };
  const move = () => {
    const top = scroller.scrollTop;
    if (isForward ? top > farthestTop : top < farthestTop) farthestTop = top;
    if (Math.abs(top - farthestTop) > TURNS_AFTER_PX) {
      isForward = top > farthestTop;
      farthestTop = top;
    }
    if (settle && isResting) takenUpAt = performance.now();
    isResting = false;
    restSoon();
    frames.request();
  };
  // A finger that lies still on the glass still holds the picture.
  const touch = ({ touches }: TouchEvent) => {
    isTouched = touches.length > 0;
    if (!isResting) restSoon();
  };
  const TOUCHES = ['touchstart', 'touchend', 'touchcancel'] as const;
  scroller.addEventListener('scroll', move, { passive: true });
  if (settle) for (const kind of TOUCHES) (scroller as HTMLElement).addEventListener(kind, touch, { passive: true });
  frames.request();
  return {
    request: () => frames.request(),
    stop() {
      cancelRest();
      frames.stop();
      scroller.removeEventListener('scroll', move);
      for (const kind of TOUCHES) (scroller as HTMLElement).removeEventListener(kind, touch);
    },
  };
}

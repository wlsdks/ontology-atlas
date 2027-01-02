import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

import {
  FOLLOWING,
  afterScroll,
  afterUpwardIntent,
  afterWrite,
  followStep,
  resumeFollowing,
  showsJump,
  type FollowState,
  type ScrollBox,
} from './transcript-follow';
import { createFrameLoop } from '@/shared/lib/scheduling/frame-loop';

const UPWARD_KEYS = new Set(['ArrowUp', 'PageUp', 'Home']);
const WHEEL_LINE_PX = 40;
const FRAME_MS = 1000 / 60;
const MAX_STEP_MS = 64;
/** For so long after rows left or got shorter the box may still be moved up for it; a fold gets shorter in each frame. */
const SETTLES_MS = 100;

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement
    && (target.isContentEditable || target.matches('input, textarea, select'))
  );
}

/**
 * Keeps `scrollerRef` on its end while the person is there. Growth of `contentRef`, its one child,
 * is observed after layout, so nothing runs per chunk and a reader higher up is never written.
 */
export function useTranscriptFollow({
  scrollerRef,
  contentRef,
  reducedMotion,
}: {
  scrollerRef: RefObject<HTMLElement | null>;
  contentRef: RefObject<HTMLElement | null>;
  reducedMotion: boolean;
}): { jumpVisible: boolean; follow: () => void; restore: () => void; stay: () => void; standAt: (top: number) => void; keepPlace: (changedPx: number) => void } {
  const stateRef = useRef<FollowState>(FOLLOWING);
  const restoreRef = useRef(true);
  const reducedMotionRef = useRef(reducedMotion);
  useLayoutEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);
  const [jumpVisible, setJumpVisible] = useState(false);
  const resumeRef = useRef<(() => void) | null>(null);
  const stayRef = useRef<(() => void) | null>(null);
  const standAtRef = useRef<((top: number) => void) | null>(null);

  useEffect(() => {
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    if (!scroller || !content) return;
    let lastStepAt = 0;
    let holding = false;
    /** A pointer is down in the box: its bar or a selection may be drawn up. */
    let isPressed = false;
    let jumpShown = false;
    let lastClientHeight = scroller.clientHeight;
    // A wheel scrolls what the screen shows, two frames behind the layout: it can stop at the end that was.
    let laidOutHeight = scroller.scrollHeight;
    let lastLookHeight = laidOutHeight;
    let gaveWayAt = -Infinity;
    let nextOnScreenHeight = laidOutHeight;
    let onScreenHeight = laidOutHeight;
    const drawing = createFrameLoop(() => {
      onScreenHeight = nextOnScreenHeight;
      nextOnScreenHeight = laidOutHeight;
      return onScreenHeight !== laidOutHeight;
    });
    /**
     * Shown again after its screen was away: the browser set the box back to its top, not the person.
     * Every read does this first, since a focus or scroll event can come before the resize is reported.
     */
    const takeBackPlace = () => {
      if (lastClientHeight !== 0 || scroller.clientHeight === 0) return;
      lastClientHeight = scroller.clientHeight;
      restoreRef.current = true;
      scroller.scrollTop = stateRef.current.lastTop;
      stateRef.current = afterWrite(stateRef.current, scroller.scrollTop);
    };
    const read = (): ScrollBox => {
      takeBackPlace();
      return { scrollTop: scroller.scrollTop, scrollHeight: scroller.scrollHeight, clientHeight: scroller.clientHeight };
    };
    const syncJump = (box: ScrollBox) => {
      const next = showsJump(stateRef.current, box);
      // Under a pointer that is down it would take the press from the row it comes over.
      if (next === jumpShown || (next && isPressed)) return;
      jumpShown = next;
      setJumpVisible(next);
    };
    /** Takes in where the box stands, by the person's move or by the layout's. */
    const look = (box: ScrollBox, grownPx = 0) => {
      // A box that is not drawn stands at 0, and the line the reader left it on is still to come back to.
      if (box.clientHeight === 0) return;
      const changedPx = box.clientHeight - lastClientHeight;
      // WebKit clamps between two changes of one drawing, against a height the box never keeps, so the change does not
      // say how far that went. With no pointer down none of it is a drag.
      // The same as rows fold or leave: what comes in their place pushes the end away before the move up is seen.
      const now = performance.now();
      if (box.scrollHeight < lastLookHeight) gaveWayAt = now;
      lastLookHeight = box.scrollHeight;
      // Folding rows move it less than one view; further, something else took the reader there, as a screen reader does.
      const givenPx = now - gaveWayAt < SETTLES_MS ? box.clientHeight : 0;
      const tallerPx = isPressed ? changedPx : changedPx !== 0 ? Infinity : givenPx;
      stateRef.current = afterScroll(stateRef.current, box, { grownPx, tallerPx });
    };
    const halt = () => {
      loop.cancel();
      lastStepAt = 0;
    };
    // One clock: a frame's timestamp and `performance.now()` need not share an origin.
    const step = (): boolean => {
      const now = performance.now();
      const state = stateRef.current;
      if (!state.following || holding) {
        lastStepAt = 0;
        return false;
      }
      const box = read();
      if (box.clientHeight === 0) return false;
      if (box.scrollTop < state.lastTop - 0.5) {
        // It went up before its scroll event arrived: the person's move, or rows that folded shorter.
        look(box);
        if (!stateRef.current.following) {
          lastStepAt = 0;
          syncJump(box);
          return false;
        }
      }
      const elapsedMs = lastStepAt === 0 ? FRAME_MS : Math.min(now - lastStepAt, MAX_STEP_MS);
      const top = followStep(box, {
        instant: restoreRef.current || reducedMotionRef.current,
        elapsedMs,
      });
      restoreRef.current = false;
      if (top === null) {
        lastStepAt = 0;
        return false;
      }
      scroller.scrollTop = top;
      stateRef.current = afterWrite(stateRef.current, scroller.scrollTop);
      lastStepAt = now;
      return true;
    };
    const loop = createFrameLoop(step);
    const run = () => {
      if (loop.pending || holding || !stateRef.current.following) return;
      if (step()) loop.request();
    };
    const stopForIntent = () => {
      const next = afterUpwardIntent(stateRef.current, read());
      if (next === stateRef.current) return;
      stateRef.current = next;
      halt();
      syncJump(read());
    };
    const onScroll = () => {
      const box = read();
      look(box, box.scrollHeight - onScreenHeight);
      syncJump(box);
      if (stateRef.current.following) run();
      else halt();
    };
    const onWheel = (event: WheelEvent) => {
      // A pinch is a ctrl-wheel and zooms.
      if (event.ctrlKey || event.deltaY >= 0 || !stateRef.current.following) return;
      stopForIntent();
      if (stateRef.current.following) return;
      // WebKit scrolls a wheel off the main thread, and a queued follow write lands over it.
      event.preventDefault();
      scroller.scrollTop += event.deltaY * (event.deltaMode === 1 ? WHEEL_LINE_PX : event.deltaMode === 2 ? scroller.clientHeight : 1);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const upward = UPWARD_KEYS.has(event.key) || (event.key === ' ' && event.shiftKey);
      if (!upward || event.defaultPrevented || isEditable(event.target)) return;
      stopForIntent();
    };
    const onFocusIn = (event: FocusEvent) => {
      if (event.target !== scroller && !isEditable(event.target)) stopForIntent();
    };
    const onTouchEnd = () => {
      holding = false;
      syncJump(read());
      run();
    };
    const onTouchStart = (event: TouchEvent) => {
      holding = true;
      halt();
      // Text React replaces mid-touch releases the touch on the detached node, off the scroller.
      event.target?.addEventListener('touchend', onTouchEnd, { once: true, passive: true });
      event.target?.addEventListener('touchcancel', onTouchEnd, { once: true, passive: true });
    };
    // What is pressed stands still until its click is through, a frame after the pointer left.
    const release = createFrameLoop(() => {
      isPressed = false;
      holding = false;
      syncJump(read());
      run();
      return false;
    });
    const onPointerDown = ({ pointerType }: PointerEvent) => {
      if (pointerType === 'touch') return;
      release.cancel();
      isPressed = true;
      holding = true;
      halt();
    };
    const onPointerLeft = () => {
      if (isPressed) release.request();
    };
    const observer = new ResizeObserver(() => {
      const box = read();
      // Shorter rows moved the end up, and the box with it. Seen here, before the next text pushes the end
      // away again: from then on the same move would read as the person's.
      look(box, box.scrollHeight - onScreenHeight);
      laidOutHeight = box.scrollHeight;
      drawing.request();
      if (box.clientHeight !== lastClientHeight) {
        // Squeezed from below by a card: keep the tail in view at once.
        if (box.clientHeight < lastClientHeight) restoreRef.current = true;
        lastClientHeight = box.clientHeight;
      }
      syncJump(box);
      run();
    });
    // Late frames bring several changes at once, so a row that left is looked at before the next one comes.
    const removals = new MutationObserver((changes) => {
      if (stateRef.current.following && changes.some(({ removedNodes }) => removedNodes.length > 0)) {
        gaveWayAt = performance.now();
        look(read());
      }
    });
    removals.observe(content, { childList: true, subtree: true });
    observer.observe(content);
    observer.observe(scroller);
    scroller.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerLeft, { passive: true });
    window.addEventListener('pointercancel', onPointerLeft, { passive: true });
    scroller.addEventListener('scroll', onScroll, { passive: true });
    scroller.addEventListener('wheel', onWheel, { passive: false });
    scroller.addEventListener('keydown', onKeyDown);
    scroller.addEventListener('focusin', onFocusIn);
    scroller.addEventListener('touchstart', onTouchStart, { passive: true });
    scroller.addEventListener('touchend', onTouchEnd, { passive: true });
    scroller.addEventListener('touchcancel', onTouchEnd, { passive: true });
    stayRef.current = stopForIntent;
    standAtRef.current = (top) => {
      takeBackPlace();
      halt();
      scroller.scrollTop = top;
      // Set and not derived from the move: one from the top, or down to near the end, would go on following.
      stateRef.current = { following: false, lastTop: scroller.scrollTop };
      syncJump(read());
    };
    resumeRef.current = () => {
      const box = read();
      stateRef.current = resumeFollowing(stateRef.current, box);
      syncJump(box);
      run();
    };
    return () => {
      halt();
      release.stop();
      drawing.stop();
      observer.disconnect();
      removals.disconnect();
      scroller.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerLeft);
      window.removeEventListener('pointercancel', onPointerLeft);
      scroller.removeEventListener('scroll', onScroll);
      scroller.removeEventListener('wheel', onWheel);
      scroller.removeEventListener('keydown', onKeyDown);
      scroller.removeEventListener('focusin', onFocusIn);
      scroller.removeEventListener('touchstart', onTouchStart);
      scroller.removeEventListener('touchend', onTouchEnd);
      scroller.removeEventListener('touchcancel', onTouchEnd);
      resumeRef.current = null;
      stayRef.current = null;
      standAtRef.current = null;
    };
  }, [contentRef, scrollerRef]);

  const follow = useCallback(() => {
    resumeRef.current?.();
  }, []);
  const restore = useCallback(() => {
    restoreRef.current = true;
    resumeRef.current?.();
  }, []);
  /** What the person pressed stays where it is, though it stood at the end. */
  const stay = useCallback(() => {
    stayRef.current?.();
  }, []);
  /** Takes the reader to `top`, where they stay while more comes below. */
  const standAt = useCallback((top: number) => {
    standAtRef.current?.(top);
  }, []);
  /** Content above the reader changed height by `changedPx`; what they look at stays where it was. */
  const keepPlace = useCallback((changedPx: number) => {
    const scroller = scrollerRef.current;
    if (!scroller || changedPx === 0) return;
    scroller.scrollTop += changedPx;
    stateRef.current = afterWrite(stateRef.current, scroller.scrollTop);
  }, [scrollerRef]);
  return { jumpVisible, follow, restore, stay, standAt, keepPlace };
}

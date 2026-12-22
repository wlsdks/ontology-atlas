import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from 'react';

/** An answer that appeared, moved, took focus or asks something else takes no press for this long. */
export const ANSWER_GUARD_MS = 500;

export interface AnswerGuard {
  /** On the box that holds the answer buttons: its place is theirs. */
  ref: RefObject<HTMLDivElement | null>;
  /** On each answer button, with what a press does. */
  press: (answer: () => void) => {
    onPointerDown: () => void;
    onKeyDown: (event: KeyboardEvent) => void;
    onClick: () => void;
  };
  /** The page put focus on an answer by itself, so the next key was not meant for it yet. */
  restart: () => void;
}

const NOWHERE = { drawn: '', x: NaN, y: NaN, sinceMs: -Infinity };

/**
 * Lets an answer through only when the person can have seen what it answers. A press is ignored
 * when it began, or ended, within `ANSWER_GUARD_MS` of the buttons appearing, moving or standing
 * under another request (`drawn`, everything the card says of it); a key still held down from
 * before never answers.
 */
export function useAnswerGuard(drawn: string): AnswerGuard {
  const ref = useRef<HTMLDivElement>(null);
  const stood = useRef(NOWHERE);
  const beganEarly = useRef(false);

  const look = () => {
    const box = ref.current?.getBoundingClientRect();
    const before = stood.current;
    if (!box) stood.current = NOWHERE;
    else if (before.drawn !== drawn || !(Math.abs(box.x - before.x) < 1 && Math.abs(box.y - before.y) < 1)) {
      stood.current = { drawn, x: box.x, y: box.y, sinceMs: performance.now() };
    }
  };
  const inGuard = () => performance.now() - stood.current.sinceMs < ANSWER_GUARD_MS;
  const tooSoon = () => {
    // Inside the guard a card gliding to its place is not looked at: that place would restart it.
    if (inGuard()) return true;
    look();
    return inGuard();
  };

  useLayoutEffect(look);
  useEffect(() => {
    window.addEventListener('scroll', look, { capture: true, passive: true });
    window.addEventListener('resize', look);
    return () => {
      window.removeEventListener('scroll', look, { capture: true });
      window.removeEventListener('resize', look);
    };
  });

  return {
    ref,
    restart: useCallback(() => {
      stood.current = { ...stood.current, sinceMs: performance.now() };
    }, []),
    press: answer => ({
      onPointerDown: () => {
        beganEarly.current = tooSoon();
      },
      onKeyDown: event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        if (event.repeat) event.preventDefault();
        else beganEarly.current = tooSoon();
      },
      onClick: () => {
        const ignored = beganEarly.current || tooSoon();
        beganEarly.current = false;
        if (!ignored) answer();
      },
    }),
  };
}

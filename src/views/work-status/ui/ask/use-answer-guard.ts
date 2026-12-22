import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from 'react';

/** An answer that appeared, moved or asks something else takes no press for this long. */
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
}

/**
 * Lets an answer through only when the person can have seen what it answers. A press is ignored
 * when it began, or ended, within `ANSWER_GUARD_MS` of the buttons appearing, moving or standing
 * under another request (`drawn`, everything the row says of it); a key still held down from
 * before never answers.
 */
export function useAnswerGuard(drawn: string): AnswerGuard {
  const ref = useRef<HTMLDivElement>(null);
  const stood = useRef({ drawn: '', x: NaN, y: NaN, sinceMs: -Infinity });
  const beganEarly = useRef(false);

  const look = () => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) {
      stood.current = { drawn: '', x: NaN, y: NaN, sinceMs: -Infinity };
      return;
    }
    const before = stood.current;
    const still = before.drawn === drawn && Math.abs(box.x - before.x) < 1 && Math.abs(box.y - before.y) < 1;
    if (!still) stood.current = { drawn, x: box.x, y: box.y, sinceMs: performance.now() };
  };
  const tooSoon = () => {
    look();
    return performance.now() - stood.current.sinceMs < ANSWER_GUARD_MS;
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
        const ignored = tooSoon() || beganEarly.current;
        beganEarly.current = false;
        if (!ignored) answer();
      },
    }),
  };
}

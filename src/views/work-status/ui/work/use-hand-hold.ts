import { useEffect, useState, type RefObject } from 'react';

import { useTimeout } from '@/shared/lib/scheduling/use-timeout';

/** A pointer that lies still this long is not about to press: it was left where the last press ended. */
export const RESTS_AFTER_MS = 2000;

/**
 * Whether the person's hand is in the list, so no row may move under it: the pointer moves there, or the
 * keyboard is. After a press the pointer stays while the person types in a terminal, and a request must
 * still reach the top, so a pointer at rest holds nothing.
 */
export function useHandHold(list: RefObject<HTMLElement | null>, report: (held: boolean) => void): boolean {
  const [movedAtMs, setMovedAtMs] = useState<number | null>(null);
  const [hasFocus, setHasFocus] = useState(false);
  const held = movedAtMs !== null || hasFocus;
  useTimeout(() => setMovedAtMs(null), movedAtMs === null ? null : { at: movedAtMs + RESTS_AFTER_MS });
  useEffect(() => report(held), [report, held]);
  useEffect(() => () => report(false), [report]);
  useEffect(() => {
    const element = list.current;
    if (!element) return;
    // Twice a second is often enough to know that it still moves.
    const move = () => setMovedAtMs((before) => (before !== null && Date.now() - before < RESTS_AFTER_MS / 4 ? before : Date.now()));
    const leave = () => setMovedAtMs(null);
    const focus = (event: FocusEvent) => setHasFocus((event.target as Element).matches(':focus-visible'));
    const blur = (event: FocusEvent) => {
      if (!element.contains(event.relatedTarget as Node | null)) setHasFocus(false);
    };
    // A focused button that leaves the page sends no blur.
    const watch = new MutationObserver(() => {
      if (!element.contains(document.activeElement)) setHasFocus(false);
    });
    watch.observe(element, { childList: true, subtree: true });
    const listening = new AbortController();
    const { signal } = listening;
    element.addEventListener('pointermove', move, { signal });
    element.addEventListener('pointerdown', move, { signal });
    element.addEventListener('pointerleave', leave, { signal });
    element.addEventListener('focusin', focus, { signal });
    element.addEventListener('focusout', blur, { signal });
    return () => {
      watch.disconnect();
      listening.abort();
    };
  }, [list]);
  return held;
}

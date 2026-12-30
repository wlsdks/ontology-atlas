import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

import { holdFor } from '@/shared/lib/scheduling/delays';

/** Work that ends sooner never changes the label, so a quick save does not blink a word. */
export const BUSY_LABEL_DELAY_MS = 200;
/** A label once shown stays long enough to be read. */
export const BUSY_LABEL_HOLD_MS = 400;

/**
 * Whether the busy label stands: late to appear, and never gone before it could be read. Work already
 * under way when the button appears is said at once, since no press is being answered. A surface
 * fading out keeps its last render, busy or not, so inside one (`inert`) no word appears any more.
 * `word` is held for its own work alone: a button that turned into another act never says that one's.
 */
export function useBusyLabel(busy: boolean, label: RefObject<HTMLElement | null>, word?: string): boolean {
  const [shown, setShown] = useState(busy);
  const [workedWord, setWorkedWord] = useState(word);
  if (busy && workedWord !== word) setWorkedWord(word);
  const shownAt = useRef<number | null>(null);
  // Withdrawn in the commit that ends the work: a word that came after it would swallow the next press.
  useLayoutEffect(() => {
    if (shown) shownAt.current ??= performance.now();
    else shownAt.current = null;
    if (busy === shown) return;
    const wait = busy
      ? BUSY_LABEL_DELAY_MS
      : Math.max(0, BUSY_LABEL_HOLD_MS - (performance.now() - (shownAt.current ?? 0)));
    return holdFor(() => {
      if (busy && label.current?.closest('[inert]')) return;
      setShown(busy);
    }, wait);
  }, [busy, shown, label]);
  return shown && (busy || workedWord === word);
}

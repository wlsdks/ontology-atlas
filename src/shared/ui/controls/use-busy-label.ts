import { useEffect, useRef, useState } from 'react';

import { holdFor } from '@/shared/lib/scheduling/delays';

/** Work that ends sooner never changes the label, so a quick save does not blink a word. */
export const BUSY_LABEL_DELAY_MS = 200;
/** A label once shown stays long enough to be read. */
export const BUSY_LABEL_HOLD_MS = 400;

/**
 * Whether the busy label stands: late to appear, and never gone before it could be read. Work already
 * under way when the button appears is said at once, since no press is being answered.
 */
export function useBusyLabel(busy: boolean): boolean {
  const [shown, setShown] = useState(busy);
  const shownAt = useRef<number | null>(null);
  useEffect(() => {
    if (shown) shownAt.current ??= performance.now();
    else shownAt.current = null;
    if (busy === shown) return;
    const wait = busy
      ? BUSY_LABEL_DELAY_MS
      : Math.max(0, BUSY_LABEL_HOLD_MS - (performance.now() - (shownAt.current ?? 0)));
    return holdFor(() => setShown(busy), wait);
  }, [busy, shown]);
  return shown;
}

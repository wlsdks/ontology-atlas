import { useEffect, useRef, useState } from 'react';

import { holdFor } from '@/shared/lib/scheduling/delays';

/** Work that ends sooner never changes the label, so a quick save does not blink a word. */
export const BUSY_LABEL_DELAY_MS = 200;
/** A label once shown stays long enough to be read. */
export const BUSY_LABEL_HOLD_MS = 400;

/** Whether the busy label stands: late to appear, and never gone before it could be read. */
export function useBusyLabel(busy: boolean): boolean {
  const [shown, setShown] = useState(false);
  const shownAt = useRef(0);
  useEffect(() => {
    if (busy === shown) return;
    const wait = busy
      ? BUSY_LABEL_DELAY_MS
      : Math.max(0, BUSY_LABEL_HOLD_MS - (performance.now() - shownAt.current));
    return holdFor(() => {
      if (busy) shownAt.current = performance.now();
      setShown(busy);
    }, wait);
  }, [busy, shown]);
  return shown;
}

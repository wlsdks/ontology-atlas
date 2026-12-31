import { useTimeout } from '@/shared/lib/scheduling/use-timeout';

import { useWindowInFront } from '../use-window-in-front';

/** Shorter than this a glance passed over it. */
const READ_AFTER_MS = 1000;

/** Tells once that what stands on the page has stood there for a second with the window in front; `isUnread` arms it. */
export function useReadInSight(isUnread: boolean, onRead: () => void): void {
  const inFront = useWindowInFront();
  useTimeout(onRead, isUnread && inFront ? { after: READ_AFTER_MS } : null);
}

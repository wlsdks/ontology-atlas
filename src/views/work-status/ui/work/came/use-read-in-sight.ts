import { useSyncExternalStore } from 'react';

import { useTimeout } from '@/shared/lib/scheduling/use-timeout';

/** Shorter than this a glance passed over it. */
const READ_AFTER_MS = 1000;

const subscribeFocus = (listener: () => void) => {
  const moments = [[window, 'focus'], [window, 'blur'], [document, 'visibilitychange']] as const;
  moments.forEach(([target, moment]) => target.addEventListener(moment, listener));
  return () => moments.forEach(([target, moment]) => target.removeEventListener(moment, listener));
};
const isInFront = () => document.visibilityState === 'visible' && document.hasFocus();

/** Tells once that what stands on the page has stood there for a second with the window in front; `isUnread` arms it. */
export function useReadInSight(isUnread: boolean, onRead: () => void): void {
  const inFront = useSyncExternalStore(subscribeFocus, isInFront, () => false);
  useTimeout(onRead, isUnread && inFront ? { after: READ_AFTER_MS } : null);
}

import { useEffect, useState, useSyncExternalStore } from 'react';

import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';

/** Running reads every five seconds while it is shown; the clock and its lanes move only then. */
export const RUN_READ_INTERVAL_MS = 5000;

const subscribeVisibility = (listener: () => void) => {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
};
const readVisible = () => document.visibilityState === 'visible';
const serverVisible = () => false;

/** Whether the page is shown; a hidden page reads, counts and draws nothing. */
export function usePageVisible(): boolean {
  return useSyncExternalStore(subscribeVisibility, readVisible, serverVisible);
}

/**
 * The time the board and its clock are drawn at: now when the page is shown, then every five
 * seconds while it stays shown. Hidden, it stops; shown again, it moves at once.
 */
export function useReadClock(): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    let cancel: CancelDelay | undefined;
    const next = () => {
      cancel = pollAgain(() => {
        setNowMs(Date.now());
        next();
      }, RUN_READ_INTERVAL_MS);
    };
    const onVisibility = () => {
      cancel?.();
      cancel = undefined;
      if (!readVisible()) return;
      setNowMs(Date.now());
      next();
    };
    if (readVisible()) next();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancel?.();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
  return nowMs;
}

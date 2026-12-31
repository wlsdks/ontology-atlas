import { useEffect } from 'react';

import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';

/**
 * Runs `ask` at once and again whenever it or `stamp` is another, and after as many ms as it answers; `null` ends
 * it. A hidden window asks nothing: what fell due meanwhile is asked as it comes back.
 */
export function useAskedWhileShown(ask: (() => Promise<number | null>) | null, stamp: string): void {
  useEffect(() => {
    if (ask === null) return undefined;
    let isOver = false;
    let isDue = false;
    let cancel: CancelDelay | undefined;
    const run = async () => {
      isDue = document.visibilityState !== 'visible';
      if (isDue) return;
      const againMs = await ask();
      if (!isOver && againMs !== null) cancel = pollAgain(() => void run(), againMs);
    };
    const turned = () => {
      if (isDue) void run();
    };
    document.addEventListener('visibilitychange', turned);
    void run();
    return () => {
      isOver = true;
      cancel?.();
      document.removeEventListener('visibilitychange', turned);
    };
  }, [ask, stamp]);
}

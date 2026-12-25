import { useEffect } from 'react';

import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

/** A person who reads that a command runs hears within this that it ended. */
export const LOOK_AGAIN_MS = 5_000;

/** Asks again what a conversation at rest left running, for as long as a line on screen says that it did. */
export function useLookAgain(look: (() => void) | null | undefined): void {
  const latest = useLatestRef(look);
  const shown = Boolean(look);
  useEffect(() => {
    if (!shown) return undefined;
    let next: CancelDelay | null = null;
    const wait = () => {
      next = pollAgain(() => {
        if (!document.hidden) latest.current?.();
        wait();
      }, LOOK_AGAIN_MS);
    };
    wait();
    return () => next?.();
  }, [latest, shown]);
}

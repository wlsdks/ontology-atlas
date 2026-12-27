import { useEffect } from 'react';

import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

/** A person who reads that a command runs hears within this that it ended. */
export const LOOK_AGAIN_MS = 5_000;

/** Asks again what a conversation at rest left running, for as long as a line on screen says that it did, and at once as the window is seen again. */
export function useLookAgain(look: (() => void) | null | undefined): void {
  const latest = useLatestRef(look);
  const shown = Boolean(look);
  useEffect(() => {
    if (!shown) return undefined;
    let next: CancelDelay | null = null;
    const lookIfSeen = () => {
      if (!document.hidden) latest.current?.();
    };
    const wait = () => {
      next = pollAgain(() => {
        lookIfSeen();
        wait();
      }, LOOK_AGAIN_MS);
    };
    wait();
    document.addEventListener('visibilitychange', lookIfSeen);
    return () => {
      next?.();
      document.removeEventListener('visibilitychange', lookIfSeen);
    };
  }, [latest, shown]);
}

import { useEffect, useState } from 'react';

import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';

import { useLookAgain } from './use-look-again';

/** An agent runs short ones too as its turn ends, `git` among them: one that is over by then was not left. */
export const STILL_RUNS_AFTER_MS = 1_000;

/**
 * Whether a command that this conversation's own agent left still runs, for the chat on screen to say
 * so beside a Stop. `commandRuns` is asked as the agent comes to rest, a moment later, and again while the answer is yes.
 */
export function useCommandLeft(atRest: boolean, commandRuns: () => Promise<boolean>): boolean {
  const [runs, setRuns] = useState(false);
  useEffect(() => {
    if (!atRest) return undefined;
    let over = false;
    let again: CancelDelay | null = null;
    const tell = (now: boolean) => {
      if (!over) setRuns(now);
    };
    void commandRuns().then((now) => {
      if (now && !over) again = pollAgain(() => void commandRuns().then(tell), STILL_RUNS_AFTER_MS);
    });
    return () => {
      over = true;
      again?.();
      setRuns(false);
    };
  }, [atRest, commandRuns]);
  const shown = atRest && runs;
  useLookAgain(shown ? () => void commandRuns().then(setRuns) : null);
  return shown;
}

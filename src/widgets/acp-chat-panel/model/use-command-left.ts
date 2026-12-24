import { useEffect, useState } from 'react';

import { useLookAgain } from './use-look-again';

/**
 * Whether a command that this conversation's own agent left still runs, for the chat on screen to say
 * so beside a Stop. `commandRuns` is asked as the agent comes to rest, and again while the answer is yes.
 */
export function useCommandLeft(atRest: boolean, commandRuns: () => Promise<boolean>): boolean {
  const [runs, setRuns] = useState(false);
  useEffect(() => {
    if (!atRest) return undefined;
    let over = false;
    void commandRuns().then((now) => {
      if (!over) setRuns(now);
    });
    return () => {
      over = true;
      setRuns(false);
    };
  }, [atRest, commandRuns]);
  const shown = atRest && runs;
  useLookAgain(shown ? () => void commandRuns().then(setRuns) : null);
  return shown;
}

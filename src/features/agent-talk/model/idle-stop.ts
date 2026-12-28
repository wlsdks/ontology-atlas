import { useEffect, useRef, useState } from 'react';

import { afterRest, type CancelDelay } from '@/shared/lib/scheduling/delays';

const PUT_AWAY_IDLE_STOP_MS = 10 * 60 * 1000;

export interface IdleStop {
  /** Nobody looks at the conversation and nothing is under way in it. */
  isIdle: boolean;
  /** It was at rest when its screen was left, so the agent need not wait the ten minutes. */
  leftAtRest: boolean;
  /** It is on show, so it goes on: only what it left running is told. */
  onlyLooks: boolean;
  /** Whether a command the agent started still runs; `null` where that cannot be told and it may have started one. */
  whatRuns: () => Promise<boolean | null>;
  /** Something was once told of what runs under this agent. */
  wasTold: () => boolean;
  /** Ends the agent, with what was read of the rest it started. */
  end: (running: boolean | null) => Promise<void>;
}

/** Ends an agent nobody looks at after ten minutes at rest, never while a command it started runs. `leftNothing`: one on show was looked at, and runs none. */
export function useIdleStop({ isIdle, leftAtRest, onlyLooks, whatRuns, wasTold, end }: IdleStop): { stays: 'running' | 'perhaps' | null; leftNothing: boolean; look: () => void } {
  const [stays, setStays] = useState<'running' | 'perhaps' | 'nothing' | null>(null);
  const lookRef = useRef<(() => Promise<void>) | null>(null);
  useEffect(() => {
    if (!isIdle) return undefined;
    let current = true;
    let waiting: CancelDelay | null = null;
    if (onlyLooks) {
      const tellsWhatRuns = async () => {
        const running = await whatRuns();
        if (current) setStays(running === null ? 'perhaps' : running ? 'running' : 'nothing');
      };
      lookRef.current = tellsWhatRuns;
      void tellsWhatRuns();
      return () => {
        current = false;
        lookRef.current = null;
        setStays(null);
      };
    }
    const wait = () => {
      waiting = afterRest(() => void endUnlessRunning(true), PUT_AWAY_IDLE_STOP_MS);
    };
    const endUnlessRunning = async (rested: boolean) => {
      const running = await whatRuns();
      if (!current) return;
      // One failed read says nothing of a command known to run: only an agent never told of ends without an answer, after ten minutes.
      if (running === true || (running === null && (!rested || wasTold()))) {
        setStays(running ? 'running' : 'perhaps');
        wait();
      } else await end(running);
    };
    // Apart from the ten minutes, which an agent nothing is told of keeps however often it is asked about.
    lookRef.current = async () => {
      const running = await whatRuns();
      if (!current || running === null) return;
      if (running) setStays('running');
      else await end(false);
    };
    if (leftAtRest) void endUnlessRunning(false);
    else wait();
    return () => {
      current = false;
      waiting?.();
      lookRef.current = null;
      setStays(null);
    };
  }, [isIdle, leftAtRest, onlyLooks, whatRuns, wasTold, end]);
  const [look] = useState(() => () => void lookRef.current?.());
  return { stays: stays === 'nothing' ? null : stays, leftNothing: stays === 'nothing', look };
}

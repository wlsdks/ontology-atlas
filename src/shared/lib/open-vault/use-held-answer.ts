import { useCallback, useEffect, useState } from 'react';

import { failureCodeOf } from '@/shared/lib/failures/failure-code';
import { useDelayedVisible } from '@/shared/lib/render-timing/use-presence';
import { afterDelay } from '@/shared/lib/scheduling/sleep';

/** How long a screen may be behind before it says it is searching (NN/g: past 0.1 s, under 1 s). */
export const SEARCH_WAIT_NAMED_AFTER_MS = 400;

/** With no reply this long after the newest request, the search has failed (NN/g's 10 s limit). */
export const SEARCH_GIVE_UP_MS = 10_000;

/** The code a request that never answered fails with. */
export const NO_ANSWER_CODE = 'no-answer';

/** Rejections a newer request answers instead of; never a failure on screen. */
const OUTDATED_CODES: ReadonlySet<string> = new Set(['cancelled', 'stale-revision', 'stale-open']);

/** Whether a request failed only because a newer one answers instead. */
export function isOutdatedCode(code: string): boolean {
  return OUTDATED_CODES.has(code);
}

/** One answer as a screen holds it: for which input, from which ask, rows or a failure code. */
export type HeldAnswer<Value> =
  | { status: 'answered'; input: string; value: Value }
  | { status: 'failed'; input: string; code: string };

type Stored<Value> = HeldAnswer<Value> & {
  scope: string;
  /** The ask it answered; `null` for a refusal known without asking. */
  ask: (() => Promise<Value>) | null;
  attempt: number;
};

export interface HeldAnswerInput<Value> {
  /** The input as the screen shows it; `null` when there is nothing to ask (an empty field). */
  input: string | null;
  /** The open folder: when it changes, nothing of the old one stays drawn. */
  scope: string;
  /** Sends the current input; `null` while the answering side is not ready. A new function asks again. */
  ask: (() => Promise<Value>) | null;
  /** A failure known without asking, such as a refused snapshot. */
  refusal?: string | null;
  /** Runs before an explicit ask again: sends a refused snapshot once more. */
  beforeAskAgain?: () => void;
}

export interface HeldAnswerState<Value> {
  /** The last answer for this folder and a non-empty input: the current input's or an older one. */
  held: HeldAnswer<Value> | null;
  /** The current input is not answered yet, or a request for it is still out. */
  behind: boolean;
  /** `behind` for at least `SEARCH_WAIT_NAMED_AFTER_MS`, counted from when the screen fell behind. */
  waitNamed: boolean;
  /** Asks the current input once more ("Search again"). */
  askAgain: () => void;
}

/**
 * Hold-then-swap for one search surface: what the last answer drew stays until the current input
 * is answered, a reply for an older input is never kept, and a failure is held like an answer.
 * One request per input, per `ask` and per `askAgain`; no automatic retry.
 */
export function useHeldAnswer<Value>({
  input,
  scope,
  ask,
  refusal = null,
  beforeAskAgain,
}: HeldAnswerInput<Value>): HeldAnswerState<Value> {
  const [stored, setStored] = useState<Stored<Value> | null>(null);
  const [attempt, setAttempt] = useState(0);

  const held = stored !== null && input !== null && stored.scope === scope ? stored : null;
  // Dropped in the render that clears the field or changes the folder, not a frame later.
  if (stored !== null && held === null) setStored(null);
  const isRefused =
    refusal !== null &&
    input !== null &&
    !(held?.status === 'failed' && held.code === refusal && held.input === input && held.ask === null && held.attempt === attempt);
  if (isRefused) setStored({ status: 'failed', input, code: refusal, scope, ask: null, attempt });

  useEffect(() => {
    if (input === null || ask === null) return;
    let current = true;
    const settle = (answer: HeldAnswer<Value>) => {
      if (current) setStored({ ...answer, scope, ask, attempt });
    };
    const giveUp = afterDelay(() => settle({ status: 'failed', input, code: NO_ANSWER_CODE }), SEARCH_GIVE_UP_MS);
    ask().then(
      (value) => {
        giveUp();
        settle({ status: 'answered', input, value });
      },
      (error: unknown) => {
        const code = failureCodeOf(error) ?? 'search-failed';
        if (isOutdatedCode(code)) return;
        giveUp();
        settle({ status: 'failed', input, code });
      },
    );
    return () => {
      current = false;
      giveUp();
    };
  }, [input, scope, ask, attempt]);

  const behind =
    input !== null && !isRefused && (held === null || held.input !== input || held.ask !== ask || held.attempt !== attempt);
  const waitNamed = useDelayedVisible(behind, SEARCH_WAIT_NAMED_AFTER_MS);
  const askAgain = useCallback(() => {
    beforeAskAgain?.();
    setAttempt((previous) => previous + 1);
  }, [beforeAskAgain]);

  return { held, behind, waitNamed, askAgain };
}

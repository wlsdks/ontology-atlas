import { useEffect, useState } from 'react';

import { deadline, pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { heldAfter } from '@/shared/lib/work-status/signals/step-trail';
import { createJudge } from '@/shared/lib/work-status/late-read';
import { isWorkStatusAvailable, readStepTrail } from '@/shared/lib/work-status/tauri-work-status';
import type { StepTrailState } from './monitor-view';
import { HIDDEN_KEEP_MS } from '@/shared/lib/work-status/use-agent-sessions';

/** The pace at which Rust reads the session files; an ask itself reads memory only. */
export const TRAIL_ASK_MS = 5000;
/** Until the first answer, which waits for the session list's own first read. */
export const FIRST_TRAIL_ASK_MS = 1000;

/** What the page holds: one repository's steps, so another's are never drawn, not even once. */
type HeldTrail = { root: string } & StepTrailState;

const PENDING: StepTrailState = { status: 'pending', hands: new Map() };
const OFF: StepTrailState = { ...PENDING, status: 'off' };
const UNSUPPORTED: StepTrailState = { ...PENDING, status: 'unsupported' };

/**
 * Every hand's steps of the last 15 minutes in the repository at `root`, asked while the page is
 * visible and `enabled`, the steps switch, is on. Each ask sends the serial held, so an answer
 * carries only what changed. Switched off here or in Rust, on another repository and 10 s after the
 * page is hidden, nothing is held here, and an answer that lands later is dropped.
 */
export function useStepTrail(root: string | null, enabled: boolean): StepTrailState {
  const [trail, setTrail] = useState<HeldTrail | null>(null);
  const available = isWorkStatusAvailable();

  useEffect(() => {
    if (!root || !enabled || !available) return;
    let next: CancelDelay | undefined;
    let forgetting: CancelDelay | undefined;
    let hiddenAtMs: number | null = null;
    let serial: number | null = null;
    /** Rises when an answer still on its way may no longer be taken. */
    let turn = 0;
    const judge = createJudge(TRAIL_ASK_MS);

    const stopAsking = () => {
      next?.();
      turn += 1;
    };
    const forget = () => {
      serial = null;
      setTrail(null);
    };
    const ask = async () => {
      const asked = turn;
      const reply = judge(await readStepTrail(root, serial));
      if (asked !== turn) return;
      if (reply.kind === 'late') {
        next = pollAgain(() => void ask(), TRAIL_ASK_MS);
        return;
      }
      // eslint-disable-next-line no-restricted-syntax -- a failed ask asks for the trail again from its start, as one Rust no longer holds; the app log holds the code
      const answer = reply.kind === 'ok' ? reply.value : null;
      if (answer) {
        serial = answer.serial;
        setTrail(held => {
          const hands = heldAfter(held?.hands ?? PENDING.hands, answer, Date.now());
          return hands === held?.hands ? held : { root, status: 'read', hands };
        });
      } else {
        // Rust holds no steps now: a switch went off there, or its last read is long over. Or the ask
        // failed, and the trail is asked for again from its start.
        forget();
      }
      next = pollAgain(() => void ask(), serial === null ? FIRST_TRAIL_ASK_MS : TRAIL_ASK_MS);
    };
    const onVisibility = () => {
      stopAsking();
      forgetting?.();
      if (document.visibilityState !== 'visible') {
        hiddenAtMs ??= Date.now();
        forgetting = deadline(forget, HIDDEN_KEEP_MS);
        return;
      }
      // A hidden page's timers may not have run.
      if (hiddenAtMs !== null && Date.now() - hiddenAtMs >= HIDDEN_KEEP_MS) forget();
      hiddenAtMs = null;
      void ask();
    };

    if (document.visibilityState === 'visible') void ask();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopAsking();
      forgetting?.();
      document.removeEventListener('visibilitychange', onVisibility);
      setTrail(null);
    };
  }, [root, enabled, available]);

  if (!enabled) return OFF;
  if (!available) return UNSUPPORTED;
  return trail?.root === root ? trail : PENDING;
}

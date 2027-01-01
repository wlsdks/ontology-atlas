import type { BoxNotice } from '@/features/talk-box';

import type { Left } from './left-to-do';

export type Step = 'commit' | 'push' | 'merge';

export const stepOf = (left: Left): Step | null => {
  if (left.is === 'uncommitted') return 'commit';
  if (left.is === 'here') return 'push';
  return left.is === 'pushed' || left.is === 'beyond' ? 'merge' : null;
};

/** What became of the words: `null` is that the agent has them. */
export type NotAsked = Extract<BoxNotice, { is: 'refused' }> | 'not-told' | 'in-terminal' | 'not-opened';

export interface AskedStep<S extends string = Step> {
  step: S;
  atMs: number;
  /** What was left as it was asked. */
  left: string;
  /** `came-back`: the agent is done and the same is still left. */
  is: 'sending' | 'sent' | 'not-asked' | 'came-back';
  why: NotAsked | null;
  /** When the first turn after it ended: what the agent does later is another matter. */
  turnEndedAtMs: number | null;
}

export interface AfterAsking {
  isAtRest: boolean;
  /** When Git was last asked for its worktree. */
  readAtMs: number;
  nowMs: number;
}

/** How long an agent may take to begin, and Git to be asked again after it ended. */
const SETTLES_MS = 12_000;

/** Whether the agent still has the step in hand: until its turn ended and Git was asked after that. */
export function isUnderWay({ is, atMs, turnEndedAtMs }: AskedStep<string>, { isAtRest, readAtMs, nowMs }: AfterAsking): boolean {
  if (is !== 'sent') return is === 'sending';
  const endedAtMs = turnEndedAtMs ?? (isAtRest && nowMs - atMs > SETTLES_MS ? atMs + SETTLES_MS : null);
  // A step that changed nothing moves no stamp, so Git may not be asked again.
  return endedAtMs === null || (readAtMs <= endedAtMs && nowMs - endedAtMs < SETTLES_MS);
}

/** The step last asked of each task's agent, or whatever else it was last sent. It lives as long as the app, so leaving Work and coming back finds it. */
export function createAskedSteps<S extends string = Step>(now: () => number) {
  let steps: Readonly<Record<string, AskedStep<S>>> = {};
  const listeners = new Set<() => void>();
  const set = (task: string, step: AskedStep<S>) => {
    steps = { ...steps, [task]: step };
    listeners.forEach((listener) => listener());
  };
  return {
    read: () => steps,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Hears when the last turn of a task's agent ended. */
    sawTurnEnd(task: string, endedAtMs: number) {
      const step = steps[task];
      if (step?.is === 'sent' && step.turnEndedAtMs === null && endedAtMs > step.atMs) set(task, { ...step, turnEndedAtMs: endedAtMs });
    },
    /** The agent is done with it, and this is left now; `null` where nobody knows. */
    settle(task: string, left: string | null) {
      const step = steps[task];
      if (step?.is === 'sent' && step.left === left) return set(task, { ...step, is: 'came-back' });
      if (step === undefined || step.is === 'sending') return undefined;
      const { [task]: _done, ...others } = steps;
      steps = others;
      listeners.forEach((listener) => listener());
      return undefined;
    },
    /** One press sends once: another waits until this one was answered. */
    async ask(task: string, step: S, left: string, send: () => Promise<NotAsked | null>): Promise<void> {
      if (steps[task]?.is === 'sending') return;
      const asked: AskedStep<S> = { step, left, atMs: now(), is: 'sending', why: null, turnEndedAtMs: null };
      set(task, asked);
      const why = await send();
      if (steps[task] === asked) set(task, { ...asked, is: why === null ? 'sent' : 'not-asked', why });
    },
  };
}

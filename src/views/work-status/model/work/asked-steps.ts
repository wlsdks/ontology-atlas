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

export interface AskedStep {
  step: Step;
  atMs: number;
  is: 'sending' | 'sent' | 'not-asked';
  why: NotAsked | null;
}

export interface AfterAsking {
  /** When its last turn ended, where Atlas hears of that. */
  turnEndedAtMs: number | null;
  isAtRest: boolean;
  /** When Git was last asked for its worktree. */
  readAtMs: number;
  nowMs: number;
}

/** How long an agent may take to begin, and Git to be asked again after it ended. */
const SETTLES_MS = 12_000;

/** Whether the agent still has the step in hand: until its turn ended and Git was asked after that. */
export function isUnderWay({ is, atMs }: AskedStep, { turnEndedAtMs, isAtRest, readAtMs, nowMs }: AfterAsking): boolean {
  if (is !== 'sent') return is === 'sending';
  const endedAtMs = turnEndedAtMs !== null && turnEndedAtMs > atMs ? turnEndedAtMs : isAtRest && nowMs - atMs > SETTLES_MS ? atMs + SETTLES_MS : null;
  // A step that changed nothing moves no stamp, so Git may not be asked again.
  return endedAtMs === null || (readAtMs <= endedAtMs && nowMs - endedAtMs < SETTLES_MS);
}

/** The step last asked of each task's agent. It lives as long as the app, so leaving Work and coming back finds it. */
export function createAskedSteps(now: () => number) {
  let steps: Readonly<Record<string, AskedStep>> = {};
  const listeners = new Set<() => void>();
  const set = (task: string, step: AskedStep) => {
    steps = { ...steps, [task]: step };
    listeners.forEach((listener) => listener());
  };
  return {
    read: () => steps,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** One press sends once: another waits until this one was answered. */
    async ask(task: string, step: Step, send: () => Promise<NotAsked | null>): Promise<void> {
      if (steps[task]?.is === 'sending') return;
      const asked: AskedStep = { step, atMs: now(), is: 'sending', why: null };
      set(task, asked);
      const why = await send();
      if (steps[task] === asked) set(task, { ...asked, is: why === null ? 'sent' : 'not-asked', why });
    },
  };
}

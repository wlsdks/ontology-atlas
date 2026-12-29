import type { AgentSessionRow } from '@/shared/contract/work-status';
import { handKeyOf, type HeldHands } from '@/shared/lib/work-status/signals/step-trail';
import type { TrailStep } from '@/shared/lib/work-status/tauri-work-status';

import { commandKeyOf, type SeenCommand, type SeenCommands } from './activity/seen-commands';

export interface StepOfTicket extends Pick<SeenCommand, 'command' | 'place'> {
  key: string;
  step: Omit<TrailStep, 'seq'>;
  /** A subagent did it, not the session itself. */
  isOfSubagent: boolean;
}

/** The hands at work in one worktree: a session there without the subagents it has elsewhere, and a subagent sent there. */
function handsIn(worktree: string, rows: readonly AgentSessionRow[]): string[] {
  return rows.flatMap(({ pid, worktreeId, subagents }) => {
    const running = (subagents?.running ?? []).filter((run) => (run.worktreeId ?? worktreeId) === worktree);
    return [...(worktreeId === worktree ? [handKeyOf({ pid, subagent: null })] : []), ...running.map(({ number }) => handKeyOf({ pid, subagent: number }))];
  });
}

/** Whether what the agent of a worktree does is told at all: one Atlas cannot read is not one that does nothing. */
export type StepsTold = 'told' | 'not-told' | 'not-read-yet';

export function areStepsTold(worktree: string | null, rows: readonly AgentSessionRow[], hands: HeldHands, isReading: { sessions: boolean; trail: boolean }): StepsTold {
  if (worktree === null) return 'not-told';
  if (isReading.sessions) return 'not-read-yet';
  const here = handsIn(worktree, rows);
  if (here.some((key) => hands.has(key))) return 'told';
  if (here.length > 0 && isReading.trail) return 'not-read-yet';
  return rows.some(({ worktreeId, steps }) => worktreeId === worktree && steps) ? 'told' : 'not-told';
}

/** What was done in the worktree of a ticket in the last 15 minutes, the newest first. O(steps log steps). */
export function stepsOfTicket(worktree: string | null, rows: readonly AgentSessionRow[], hands: HeldHands, seen: SeenCommands): StepOfTicket[] {
  if (worktree === null) return [];
  const steps = handsIn(worktree, rows).flatMap((key) => {
    const hand = hands.get(key);
    return (hand?.steps ?? []).map((step): StepOfTicket => {
      const found = seen.get(commandKeyOf(key, step));
      return { key: `${key}:${step.seq}`, step, isOfSubagent: hand!.subagent !== null, command: found?.command ?? null, place: found?.place ?? 'in-front' };
    });
  });
  return steps.sort((one, other) => other.step.startedAtMs - one.step.startedAtMs);
}

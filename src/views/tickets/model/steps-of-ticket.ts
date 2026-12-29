import type { AgentSessionRow } from '@/shared/contract/work-status';
import { handKeyOf, type HeldHands } from '@/shared/lib/work-status/signals/step-trail';
import type { TrailStep } from '@/shared/lib/work-status/tauri-work-status';

export interface StepOfTicket {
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

/** What was done in the worktree of a ticket in the last 15 minutes, the newest first. O(steps log steps). */
export function stepsOfTicket(worktree: string | null, rows: readonly AgentSessionRow[], hands: HeldHands): StepOfTicket[] {
  if (worktree === null) return [];
  const steps = handsIn(worktree, rows).flatMap((key) => {
    const hand = hands.get(key);
    return (hand?.steps ?? []).map((step) => ({ key: `${key}:${step.seq}`, step, isOfSubagent: hand!.subagent !== null }));
  });
  return steps.sort((one, other) => other.step.startedAtMs - one.step.startedAtMs);
}

import { pidOfAgentKey, type RunningAgent } from '@/shared/lib/work-status/signals/running-board';
import type { AgentStep, TrailStep, WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';

import type { HeldHand, StepTrailState } from '@/shared/lib/work-status/signals/step-trail';

/** One step of an opened session: its lead's or a subagent's. */
export interface OpenedStep {
  key: string;
  step: Omit<AgentStep, 'line'> & { line: TrailStep['line'] };
}

export interface OpenedFile {
  key: string;
  path: string;
  /** When it was last written; `null` when Git gave no time. */
  atMs: number | null;
}

/** By key, which an ended session keeps while its program is gone. */
const handsOf = (trail: StepTrailState, { key }: Pick<RunningAgent, 'key'>): HeldHand[] => {
  const pid = pidOfAgentKey(key);
  return pid === null ? [] : [...trail.hands.values()].filter(hand => hand.pid === pid);
};

/**
 * The steps of a session and its subagents, newest first: the last 15 minutes where the trail was
 * read, else the few steps the list carries for the lead. O(steps log steps).
 */
export function openedSteps(agent: Pick<RunningAgent, 'key' | 'recent'>, trail: StepTrailState): OpenedStep[] {
  const held = handsOf(trail, agent).flatMap(hand => hand.steps.map(step => ({ key: `${hand.subagent ?? 0}:${step.seq}`, step })));
  const steps: OpenedStep[] = held.length > 0 ? held : agent.recent.map((step, index) => ({ key: `${step.startedAtMs}:${step.tool}:${index}`, step }));
  return steps.sort((a, b) => b.step.startedAtMs - a.step.startedAtMs);
}

/** The worktree's uncommitted files, newest first. O(files log files). */
export const openedFiles = (agent: Pick<RunningAgent, 'worktreeId'>, activity: WorktreeActivity | null): OpenedFile[] =>
  (activity?.files ?? [])
    .map(({ path, changedAt }) => ({ key: `${agent.worktreeId}:${path}`, path, atMs: changedAt === null ? null : changedAt * 1000 }))
    .sort((a, b) => (b.atMs ?? 0) - (a.atMs ?? 0));

/**
 * `held` with what `latest` says of the same entries now, so an entry held in place still says how
 * it went. O(entries).
 */
export function heldInPlace<T extends { key: string }>(held: readonly T[], latest: readonly T[]): T[] {
  const now = new Map(latest.map(each => [each.key, each]));
  return held.map(each => now.get(each.key) ?? each);
}

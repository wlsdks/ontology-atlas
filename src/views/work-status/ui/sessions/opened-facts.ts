import { pidOfAgentKey, type RunningAgent } from '@/shared/lib/work-status/signals/running-board';
import type { AgentStep, TrailStep, WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';

import type { HeldHand, StepTrailState } from '../../model/monitor-view';

/** One step of an opened session: its lead's or a subagent's. */
export interface OpenedStep {
  key: string;
  step: Omit<AgentStep, 'line'> & { line: TrailStep['line'] };
}

export interface OpenedFile {
  key: string;
  path: string;
  uncommitted: boolean;
  /** When it was last written, or last opened by a step; `null` when Git gave no time. */
  atMs: number | null;
}

export interface OpenedFiles {
  /** Newest first. */
  uncommitted: OpenedFile[];
  /** Every uncommitted file, past the names read too; `null` when Git did not answer. */
  uncommittedCount: number | null;
  /** Files a step opened in the last 15 minutes that are not among the uncommitted, newest first. */
  read: OpenedFile[];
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

const newestFirst = (a: OpenedFile, b: OpenedFile) => (b.atMs ?? 0) - (a.atMs ?? 0);

/** The files of an opened session: its worktree's uncommitted ones, then what its steps opened. O(files + steps). */
export function openedFiles(agent: Pick<RunningAgent, 'key' | 'worktreeId'>, activity: WorktreeActivity | null, trail: StepTrailState): OpenedFiles {
  const uncommitted = (activity?.files ?? [])
    .map(file => ({ key: `${agent.worktreeId}:${file.path}`, path: file.path, uncommitted: true, atMs: file.changedAt === null ? null : file.changedAt * 1000 }))
    .sort(newestFirst);
  const changed = new Set(uncommitted.map(file => file.key));
  const read = new Map<string, OpenedFile>();
  for (const step of handsOf(trail, agent).flatMap(hand => hand.steps)) {
    // As the field says it: a step's files are known when it ends.
    const atMs = step.endedAtMs ?? step.startedAtMs;
    for (const file of step.files) {
      const key = `${file.worktreeId}:${file.path}`;
      if (changed.has(key) || (read.get(key)?.atMs ?? 0) >= atMs) continue;
      read.set(key, { key, path: file.path, uncommitted: false, atMs });
    }
  }
  return { uncommitted, uncommittedCount: activity?.uncommitted ?? null, read: [...read.values()].sort(newestFirst) };
}

/**
 * The files shown before "more" is pressed, at most `room`: up to three read ones, and the
 * uncommitted ones in the rest of the room.
 */
export function firstFiles({ uncommitted, read }: OpenedFiles, room: number): OpenedFile[] {
  const reads = Math.min(read.length, Math.max(3, room - uncommitted.length));
  return [...uncommitted.slice(0, room - reads), ...read.slice(0, reads)];
}

/**
 * `held` with what `latest` says of the same entries now, so an entry held in place still says how
 * it went. O(entries).
 */
export function heldInPlace<T extends { key: string }>(held: readonly T[], latest: readonly T[]): T[] {
  const now = new Map(latest.map(each => [each.key, each]));
  return held.map(each => now.get(each.key) ?? each);
}

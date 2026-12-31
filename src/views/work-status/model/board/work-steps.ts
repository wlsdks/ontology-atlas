import type { WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';

import type { BoardLine } from './board-lines';

export const WORK_STEPS = ['start', 'change', 'push', 'merge'] as const;
export type WorkStep = (typeof WORK_STEPS)[number];
export type StepStands = 'done' | 'now' | 'ahead';

const isPushAsked = ({ agent }: BoardLine): boolean => {
  const ask = agent?.row.session?.agent.ask;
  return ask?.kind === 'atlas' ? ask.question.kind === 'push' : ask?.push != null;
};

/** How far the work in a worktree has come, with no push where no remote is set; `null` where it has no way of its own to the base, as on the base itself. */
export function workStepsOf(line: BoardLine, activity: WorktreeActivity | undefined, hasRemote: boolean | null): Partial<Record<WorkStep, StepStands>> | null {
  const { worktree } = line;
  if (worktree === null || worktree.missing || worktree.standing === 'base' || worktree.standing === 'unknown' || activity === undefined) return null;
  const at = (now: number) => Object.fromEntries(WORK_STEPS.map((step, place) => [step, place < now ? 'done' : place === now ? 'now' : 'ahead'] as const).filter(([step]) => step !== 'push' || hasRemote !== false));
  if (line.group === 'merged') return at(WORK_STEPS.length);
  if (isPushAsked(line)) return at(2);
  const hasCommits = (worktree.ahead ?? 0) > 0;
  if (!hasCommits || (activity.uncommitted ?? 0) > 0) return at(1);
  return at(activity.unpushed === 0 || hasRemote === false ? 3 : 2);
}

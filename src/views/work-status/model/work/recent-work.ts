import type { RowRead, TicketRow } from '@/shared/contract/tickets';
import type { WorktreeRow } from '@/shared/contract/work-status';

/** One earlier piece of work. `key` names it as long as it is listed. */
export type RecentWork =
  | { is: 'task'; key: string; task: string; atMs: number }
  /** `points`: what it left and nobody settled. `branch`: the one to go on with, `null` once main has it. */
  | { is: 'ticket'; key: string; number: string; title: string; points: number; branch: string | null; atMs: number }
  | { is: 'branch'; key: string; branch: string; worktree: string; commits: number | null; atMs: number };

/** What is known now of a task that Atlas started. */
export interface TaskNow {
  id: string;
  branch: string;
  /** Nobody works in it, it waits for no answer, and its folder is there. */
  isAtRest: boolean;
  /** Whether main has its commits; `null` until its changes were read. */
  hasLanded: boolean | null;
  /** It changed no file. */
  isUnchanged: boolean;
  /** When its agent last came to rest, else when it was started. */
  atMs: number;
}

export interface EarlierWork {
  tickets: readonly RowRead[];
  worktrees: readonly WorktreeRow[];
  /** Every task on the list: one that works stands there, and is left out here with its ticket and branch. */
  tasks: readonly TaskNow[];
}

export interface Recent {
  toGoOn: RecentWork[];
  finished: RecentWork[];
}

const newestFirst = (one: RecentWork, other: RecentWork) => other.atMs - one.atMs;

const isBusy = ({ state, agentNow }: TicketRow) => state === 'working' || state === 'waits-for-you' || agentNow === 'works' || agentNow === 'waits-for-you';

/**
 * Earlier work, each once and the newest first, a task that changed nothing after the others: what main does not have yet, and what it has. A task stands for its ticket and its
 * branch, a ticket for its branch. A ticket that main lacks is listed while it has open points. O(n log n).
 */
export function recentWorkOf({ tickets, worktrees, tasks }: EarlierWork): Recent {
  const rows = tickets.flatMap((read) => (read.kind === 'ticket' ? [read.row] : []));
  const ofTasks = new Set(tasks.map(({ branch }) => branch));
  const taskIds = new Set(tasks.map(({ id }) => id));
  const landedAtMs = new Map(rows.flatMap(({ task, state, landedAt }) => (task !== null && state === 'merged' && landedAt !== null ? [[task, Date.parse(landedAt)] as const] : [])));

  const toGoOn: RecentWork[] = [];
  const finished: RecentWork[] = [];
  for (const { id, isAtRest, hasLanded, atMs } of tasks) {
    if (!isAtRest || hasLanded === null) continue;
    (hasLanded ? finished : toGoOn).push({ is: 'task', key: `task ${id}`, task: id, atMs: hasLanded ? (landedAtMs.get(id) ?? atMs) : atMs });
  }

  const taken = new Set(ofTasks);
  for (const row of rows) {
    const { number, title, state, report, branch, task, landedAt, lastWordAt } = row;
    const isOfTask = (task !== null && taskIds.has(task)) || (branch !== null && ofTasks.has(branch));
    const points = report.kind === 'closed' ? report.left : 0;
    const hasLanded = state === 'merged';
    const isLeft = !hasLanded && points > 0 && state !== 'gone';
    if (branch !== null && (isBusy(row) || isLeft || hasLanded)) taken.add(branch);
    if (isOfTask || isBusy(row) || !(hasLanded || isLeft)) continue;
    (hasLanded ? finished : toGoOn).push({ is: 'ticket', key: `ticket ${number}`, number, title, points, branch: hasLanded ? null : branch, atMs: Date.parse((hasLanded ? landedAt : null) ?? lastWordAt) });
  }

  for (const { id, branch, mainCheckout, missing, standing, agentProcesses, ahead, lastCommitAt } of worktrees) {
    if (branch === null || mainCheckout || missing || standing !== 'ahead' || agentProcesses.length > 0 || taken.has(branch)) continue;
    toGoOn.push({ is: 'branch', key: `branch ${branch}`, branch, worktree: id, commits: ahead, atMs: (lastCommitAt ?? 0) * 1000 });
  }
  const unchanged = new Set(tasks.flatMap(({ id, isUnchanged }) => (isUnchanged ? [`task ${id}`] : [])));
  const changedFirst = (one: RecentWork, other: RecentWork) => Number(unchanged.has(one.key)) - Number(unchanged.has(other.key)) || newestFirst(one, other);
  return { toGoOn: toGoOn.sort(changedFirst), finished: finished.sort(newestFirst) };
}

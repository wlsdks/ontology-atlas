import type { RowRead } from '@/shared/contract/tickets';
import type { WorktreeRow } from '@/shared/contract/work-status';

/** What an earlier piece of work left, for a new task to go on with. */
export type GoOnWith =
  | { is: 'ticket'; number: string; title: string; points: number; branch: string | null }
  | { is: 'branch'; branch: string; commits: number | null; lastCommitAtMs: number | null };

const MOST_SHOWN = 3;

export interface EarlierWork {
  tickets: readonly RowRead[];
  worktrees: readonly WorktreeRow[];
  /** The branches of the tasks Atlas started, which stand in the list already. */
  tasksOn: ReadonlySet<string>;
}

/**
 * The tickets that were closed with points nobody settled, the last word first, then the branches with commits the main one lacks, the
 * newest first. What an agent works on now is not left. O(n log n).
 */
export function goOnWith({ tickets, worktrees, tasksOn }: EarlierWork): GoOnWith[] {
  const open = tickets
    .flatMap((read) => (read.kind === 'ticket' ? [read.row] : []))
    .filter(({ state, agentNow, report }) => report.kind === 'closed' && report.left > 0 && state !== 'working' && state !== 'waits-for-you' && state !== 'gone' && agentNow !== 'works' && agentNow !== 'waits-for-you')
    .toSorted((a, b) => Date.parse(b.lastWordAt) - Date.parse(a.lastWordAt))
    .map(({ number, title, state, report, branch }): GoOnWith => ({ is: 'ticket', number, title, points: report.kind === 'closed' ? report.left : 0, branch: state === 'merged' ? null : branch }));
  const ofTickets = new Set(tickets.flatMap((read) => (read.kind === 'ticket' && read.row.branch !== null ? [read.row.branch] : [])));
  const branches = worktrees
    .filter(({ branch, mainCheckout, missing, standing, agentProcesses }) => branch !== null && !mainCheckout && !missing && standing === 'ahead' && agentProcesses.length === 0 && !tasksOn.has(branch) && !ofTickets.has(branch))
    .toSorted((a, b) => (b.lastCommitAt ?? 0) - (a.lastCommitAt ?? 0))
    .map(({ branch, ahead, lastCommitAt }): GoOnWith => ({ is: 'branch', branch: branch!, commits: ahead, lastCommitAtMs: lastCommitAt === null ? null : lastCommitAt * 1000 }));
  return [...open, ...branches].slice(0, MOST_SHOWN);
}

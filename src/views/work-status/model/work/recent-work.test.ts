import { expect, it } from 'vitest';

import type { RowRead, TicketRow } from '@/shared/contract/tickets';
import type { WorktreeRow } from '@/shared/contract/work-status';

import { recentWorkOf, type EarlierWork, type TaskNow } from './recent-work';

const ticket = (number: string, patch: Partial<TicketRow> = {}): RowRead => ({
  kind: 'ticket',
  row: { number, title: `Title of ${number}`, state: 'at-rest', agentNow: 'nobody-seen', report: { kind: 'closed', closedAt: '2026-12-29T00:00:00Z', left: 2 }, agent: 'claude-code', task: null, branch: `feat/${number}`, writtenAt: '', beganAt: null, lastWordAt: '2026-12-29T00:00:00Z', waitingSinceAt: null, landedAt: null, places: [], outside: null, sharesWith: [], ...patch },
});
const merged = (number: string, patch: Partial<TicketRow> = {}) => ticket(number, { state: 'merged', landedAt: '2026-12-30T00:00:00Z', ...patch });
const worktree = (branch: string, patch: Partial<WorktreeRow> = {}): WorktreeRow => ({ id: branch, path: `/code/${branch}`, branch, head: null, mainCheckout: false, missing: false, standing: 'ahead', ahead: 3, lastCommitAt: 100, lastCommitAuthor: null, lock: null, agentProcesses: [], ...patch });
const task = (id: string, patch: Partial<TaskNow> = {}): TaskNow => ({ id, branch: `task/${id}`, isAtRest: true, hasLanded: false, isUnchanged: false, atMs: 1000, ...patch });
const namesOf = (work: Partial<EarlierWork>) => {
  const { toGoOn, finished } = recentWorkOf({ tickets: [], worktrees: [], tasks: [], ...work });
  return { toGoOn: toGoOn.map(({ key }) => key), finished: finished.map(({ key }) => key) };
};

it('lists no ticket that an agent works on, that waits for the person, or that has nothing open and is not in main', () => {
  expect(namesOf({ tickets: [
    ticket('T-1', { agentNow: 'works' }),
    ticket('T-2', { state: 'working' }),
    ticket('T-3', { state: 'waits-for-you' }),
    ticket('T-4', { report: { kind: 'closed', closedAt: '', left: 0 } }),
    ticket('T-5', { report: { kind: 'not-given' } }),
    ticket('T-6'),
  ] })).toEqual({ toGoOn: ['ticket T-6'], finished: [] });
});

it('lists a branch with commits main lacks, nobody in it, and no task or ticket that stands for it', () => {
  expect(namesOf({
    tickets: [ticket('T-1'), ticket('T-2', { report: { kind: 'closed', closedAt: '', left: 0 } })],
    tasks: [task('one')],
    worktrees: [
      worktree('merged', { standing: 'merged' }),
      worktree('main', { mainCheckout: true }),
      worktree('task/one'),
      worktree('feat/T-1'),
      worktree('feat/T-2', { lastCommitAt: 50 }),
      worktree('somebody-there', { agentProcesses: [{} as WorktreeRow['agentProcesses'][number]] }),
      worktree('older', { lastCommitAt: 10 }),
      worktree('left'),
    ],
  }).toGoOn).toEqual(['ticket T-1', 'branch left', 'branch feat/T-2', 'branch older', 'task one']);
});

it('tells what main has apart from what it lacks, and says of nothing unread that it is either', () => {
  expect(namesOf({ tasks: [task('left'), task('landed', { hasLanded: true }), task('unread', { hasLanded: null }), task('works', { isAtRest: false })], tickets: [merged('T-1')] }))
    .toEqual({ toGoOn: ['task left'], finished: ['ticket T-1', 'task landed'] });
});

it('puts a task that changed nothing after what there is to go on with', () => {
  expect(namesOf({ tasks: [task('changed-nothing', { isUnchanged: true, atMs: 9000 }), task('older'), task('newer', { atMs: 2000 })] }).toGoOn)
    .toEqual(['task newer', 'task older', 'task changed-nothing']);
});

it('lists a task once with its ticket, at the time main took it', () => {
  const { finished, toGoOn } = recentWorkOf({ tasks: [task('one', { hasLanded: true }), task('works', { isAtRest: false })], tickets: [merged('T-1', { task: 'one' }), ticket('T-2', { task: 'works' })], worktrees: [] });
  expect(finished).toEqual([{ is: 'task', key: 'task one', task: 'one', atMs: Date.parse('2026-12-30T00:00:00Z') }]);
  expect(toGoOn).toEqual([]);
});

it('goes on with no branch of a ticket that main has', () => {
  const { finished, toGoOn } = recentWorkOf({ tickets: [merged('T-1'), ticket('T-2')], worktrees: [], tasks: [] });
  expect(finished).toMatchObject([{ branch: null, points: 2 }]);
  expect(toGoOn).toMatchObject([{ branch: 'feat/T-2' }]);
});

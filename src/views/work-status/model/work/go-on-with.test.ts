import { expect, it } from 'vitest';

import type { RowRead, TicketRow } from '@/shared/contract/tickets';
import type { WorktreeRow } from '@/shared/contract/work-status';

import { goOnWith } from './go-on-with';

const ticket = (number: string, patch: Partial<TicketRow> = {}): RowRead => ({
  kind: 'ticket',
  row: { number, title: `Title of ${number}`, state: 'at-rest', agentNow: 'nobody-seen', report: { kind: 'closed', closedAt: '2026-12-29T00:00:00Z', left: 2 }, agent: 'claude-code', task: null, branch: `feat/${number}`, writtenAt: '', beganAt: null, lastWordAt: '2026-12-29T00:00:00Z', waitingSinceAt: null, landedAt: null, places: [], outside: null, sharesWith: [], ...patch },
});
const worktree = (branch: string, patch: Partial<WorktreeRow> = {}): WorktreeRow => ({ id: branch, path: `/code/${branch}`, branch, head: null, mainCheckout: false, missing: false, standing: 'ahead', ahead: 3, lastCommitAt: 100, lastCommitAuthor: null, lock: null, agentProcesses: [], ...patch });
const namesOf = (tickets: RowRead[], worktrees: WorktreeRow[] = [], tasksOn: string[] = []) => goOnWith({ tickets, worktrees, tasksOn: new Set(tasksOn) }).map((left) => (left.is === 'ticket' ? left.number : left.branch));

it('offers no ticket that an agent works on, that waits for the person, or whose points are settled', () => {
  expect(namesOf([
    ticket('T-1', { agentNow: 'works' }),
    ticket('T-2', { state: 'working' }),
    ticket('T-3', { state: 'waits-for-you' }),
    ticket('T-4', { report: { kind: 'closed', closedAt: '', left: 0 } }),
    ticket('T-5', { report: { kind: 'not-given' } }),
    ticket('T-6'),
  ])).toEqual(['T-6']);
});

it('offers a branch the list does not show already, with nobody in it and commits main lacks', () => {
  expect(namesOf([ticket('T-1')], [
    worktree('merged', { standing: 'merged' }),
    worktree('main', { mainCheckout: true }),
    worktree('of-a-task'),
    worktree('feat/T-1'),
    worktree('somebody-there', { agentProcesses: [{} as WorktreeRow['agentProcesses'][number]] }),
    worktree('older', { lastCommitAt: 10 }),
    worktree('left'),
  ], ['of-a-task'])).toEqual(['T-1', 'left', 'older']);
});

it('shows three at most, and goes on with no branch of a ticket that main has', () => {
  expect(namesOf(['T-1', 'T-2', 'T-3', 'T-4'].map((number) => ticket(number)))).toHaveLength(3);
  expect(goOnWith({ tickets: [ticket('T-1', { state: 'merged' }), ticket('T-2')], worktrees: [], tasksOn: new Set() })).toMatchObject([{ branch: null }, { branch: 'feat/T-2' }]);
});

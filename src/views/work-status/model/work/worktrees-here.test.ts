import { expect, it } from 'vitest';

import type { WorktreeActivity, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

import { worktreesHereOf } from './worktrees-here';

const row = (id: string, more: Partial<WorktreeRow> = {}) => ({ id, path: `/trees/${id}`, branch: id, missing: false, mainCheckout: false, lastCommitAt: 10, agentProcesses: [], ...more }) as WorktreeRow;

it('offers only the worktrees a task could work in, those nobody works in first and the newest of them before, and says no count it does not have', () => {
  const rows = [
    row('main', { mainCheckout: true }),
    row('open'),
    row('of-a-task'),
    row('detached', { branch: null }),
    row('gone', { missing: true }),
    row('unborn', { lastCommitAt: null }),
    row('older'),
    row('newer', { lastCommitAt: 20 }),
    row('at-work', { lastCommitAt: 30, agentProcesses: [{ standsHere: true }] as WorktreeRow['agentProcesses'] }),
  ];
  const activity = new Map([['newer', { uncommitted: 3 } as WorktreeActivity]]);
  expect(worktreesHereOf(rows, activity, '/trees/open', new Set(['/trees/of-a-task']))).toEqual([
    { folder: '/trees/newer', branch: 'newer', hasAgent: false, uncommitted: 3, committedAtMs: 20_000 },
    { folder: '/trees/older', branch: 'older', hasAgent: false, uncommitted: null, committedAtMs: 10_000 },
    { folder: '/trees/unborn', branch: 'unborn', hasAgent: false, uncommitted: null, committedAtMs: null },
    { folder: '/trees/at-work', branch: 'at-work', hasAgent: true, uncommitted: null, committedAtMs: 30_000 },
  ]);
});

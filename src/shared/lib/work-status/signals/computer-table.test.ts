import { describe, expect, it } from 'vitest';
import type { LoadRead, WorktreeActivity, WorktreeRow } from '../tauri-work-status';
import { computerRowsOf, creditedFilesOf, worktreeTableOf } from './computer-table';
import { EMPTY_RUNNING_MEMORY, boardAgents, runningBoardOf } from './running-board';

const NOW = 1_795_300_000_000;

function worktree(id: string, patch: Partial<WorktreeRow> = {}): WorktreeRow {
  return {
    id,
    path: `/repo/.claude/worktrees/${id}`,
    branch: `feat/${id}`,
    head: 'abc',
    mainCheckout: false,
    missing: false,
    standing: 'ahead',
    ahead: 1,
    lastCommitAt: null,
    lastCommitAuthor: null,
    lock: null,
    acpPid: null,
    agentProcesses: [],
    ...patch,
  };
}

const claude = (pid: number) => ({ pid, tool: 'claudeCode' as const, startedAt: null, terminal: null });

function activity(patch: Partial<WorktreeActivity> = {}): WorktreeActivity {
  return { stamp: 's', commits: [], onBase: false, uncommitted: 0, latestFile: null, files: [], behind: 0, unpushed: 0, committedFiles: [], committedCount: 0, ...patch };
}

const agentsOf = (worktrees: WorktreeRow[]) =>
  boardAgents(runningBoardOf({ nowMs: NOW, worktrees, sessions: [], activity: new Map(), pulse: null, waits: [], commandReads: new Map(), seen: new Set() }, EMPTY_RUNNING_MEMORY).board);

describe('computer rows', () => {
  const worktrees = [worktree('a', { agentProcesses: [claude(10)] }), worktree('b')];
  const read: LoadRead = {
    status: 'read',
    worktrees: { a: { memoryBytes: 9, cpuCores: 3, groups: [], agentsElsewhere: [] }, b: { memoryBytes: 5, cpuCores: 0.5, groups: [{ tool: 'node', count: 1, memoryBytes: 5, cpuCores: 0.5 }], agentsElsewhere: [] } },
    outside: [{ tool: 'gradleDaemon', count: 1, memoryBytes: 2_000, cpuCores: 1.5 }],
    sessions: {
      '10': {
        memoryBytes: 9,
        cpuCores: 3,
        groups: [
          { tool: 'agent', count: 1, memoryBytes: 4, cpuCores: 0.2 },
          { tool: 'rust', count: 3, memoryBytes: 5, cpuCores: 2.8 },
        ],
      },
    },
    mac: null,
  };

  it('lists each group with who started it, heaviest first, and why it offers no Stop', () => {
    const rows = computerRowsOf(read, agentsOf(worktrees));
    expect(rows.map(row => [row.program, row.holder.kind, row.cores, row.keep])).toEqual([
      ['rust', 'agent', 2.8, 'inUse'],
      ['gradleDaemon', 'none', 1.5, 'notAgents'],
      ['node', 'unknown', 0.5, null],
      ['agent', 'agent', 0.2, 'agent'],
    ]);
    expect(rows[0].holder).toMatchObject({ agentKey: 'agent:10', branch: 'feat/a' });
  });

  it('shows no old figure after a failed sample', () => {
    expect(computerRowsOf({ ...read, status: 'failed' }, agentsOf(worktrees))).toEqual([]);
    expect(computerRowsOf(null, [])).toEqual([]);
  });
});

describe('files credited', () => {
  it('names uncommitted files, then committed ones, and counts past the names read', () => {
    const read = activity({ uncommitted: 5, files: [{ path: 'a.ts', changedAt: null }, { path: 'b.ts', changedAt: null }], committedFiles: ['b.ts', 'c.ts'], committedCount: 70 });
    expect(creditedFilesOf(read, 1)).toEqual({ names: ['a.ts', 'b.ts', 'c.ts'], total: 3 + 3 + 68 });
  });

  it('credits a folder two agents share to neither', () => {
    expect(creditedFilesOf(activity({ files: [{ path: 'a.ts', changedAt: null }], uncommitted: 1 }), 2)).toBeNull();
    expect(creditedFilesOf(undefined, 1)).toBeNull();
  });
});

describe('worktree list', () => {
  it('lists 40 worktrees, the main checkout included, each once in Git\u2019s order', () => {
    const worktrees = [worktree('main', { path: '/repo', mainCheckout: true, standing: 'base' }), ...Array.from({ length: 39 }, (_, index) => worktree(`w${index}`, { standing: index % 3 === 0 ? 'merged' : 'ahead' }))];
    worktrees[5] = { ...worktrees[5], agentProcesses: [claude(5)] };
    const table = worktreeTableOf([...worktrees, worktrees[3]], new Map(), null, agentsOf(worktrees));
    expect(table.rows.map(row => row.id)).toEqual(worktrees.map(row => row.id));
    expect(table.count).toBe(40);
    expect(table.merged).toBe(13);
    expect(table.free).toBe(39);
    expect(table.rows[5].agentKeys).toEqual(['agent:5']);
  });

  it('dates a worktree by its newest commit, file or counted change', () => {
    const table = worktreeTableOf(
      [worktree('a', { lastCommitAt: (NOW - 600_000) / 1000 })],
      new Map([['a', activity({ uncommitted: 2, behind: 3, files: [{ path: 'x', changedAt: (NOW - 60_000) / 1000 }] })]]),
      { a: { watched: true, lastChangeAtMs: NOW - 120_000, steps: [] } },
      [],
    );
    expect(table.rows[0]).toMatchObject({ lastChangeAtMs: NOW - 60_000, uncommitted: 2, behind: 3, merged: false });
  });
});

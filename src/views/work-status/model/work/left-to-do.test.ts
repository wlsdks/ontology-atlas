import { expect, it } from 'vitest';

import type { WorktreeActivity, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';
import type { ListRow } from '@/widgets/work-monitor';
import { FIXTURE_NOW_MS, monitorOf, sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';

import { byFolder, filesOf, leftBy, leftIn } from './left-to-do';

const commits = (count: number) => Array.from({ length: count }, (_, index) => ({ hash: `${index}`, subject: 'fix', at: null }));
const read = (patch: Partial<WorktreeActivity> = {}): WorktreeActivity => ({ stamp: '', commits: [], onBase: false, uncommitted: 0, latestFile: null, files: [], removedFiles: [], readAtMs: 0, behind: 0, unpushed: 0, committedFiles: [], committedCount: 0, inBase: false, whole: true, ...patch });
const tree = (id: string, patch: Partial<WorktreeRow> = {}): WorktreeRow => ({ id, path: `/sample/${id}`, branch: `feat/${id}`, head: null, mainCheckout: false, missing: false, standing: 'ahead', ahead: null, lastCommitAt: FIXTURE_NOW_MS / 1000, lastCommitAuthor: null, lock: null, agentProcesses: [], ...patch });

it.each([
  ['files before commits', {}, { uncommitted: 3, commits: commits(2), unpushed: 2 }, { is: 'uncommitted', count: 3 }],
  ['commits on no remote', {}, { commits: commits(2), unpushed: 1 }, { is: 'here', count: 1 }],
  ['commits on a remote', {}, { commits: commits(2) }, { is: 'pushed', count: 2 }],
  ['more commits than one read lists', { ahead: 34 }, { commits: commits(20) }, { is: 'pushed', count: 34 }],
  ['a repository with no remote, whose whole history is on none', {}, { commits: commits(2), unpushed: 500 }, { is: 'beyond', count: 2, isKnown: true }],
  ['a push not read yet', {}, { commits: commits(2), unpushed: null }, { is: 'beyond', count: 2, isKnown: false }],
  ['no commit of its own', {}, {}, { is: 'nothing' }],
  ['commits that came in by a squash', {}, { commits: commits(2), unpushed: 2, inBase: true }, { is: 'nothing' }],
  ['a branch whose commits came in', { standing: 'merged' as const }, {}, { is: 'nothing' }],
  ['a squash Git was late to tell of', {}, { commits: commits(2), unpushed: 2, inBase: null, whole: false }, { is: 'beyond', count: 2, isKnown: false }],
  ['the base branch with commits on no remote', {}, { onBase: true, unpushed: 4 }, null],
  ['files Git did not list', {}, { uncommitted: null, commits: commits(1) }, null],
  ['commits Git did not list', {}, { commits: null }, null],
])('tells %s', (_what, worktree, activity, left) => {
  expect(leftIn({ standing: 'ahead', ahead: null, ...worktree }, read(activity))).toEqual(left);
});

it('tells the worktrees a session worked in, and none that is another session’s, only looked at, finished or gone', () => {
  const at = (id: string) => ({ worktreeId: id, worktreeIds: [id] });
  const row = { ...sessionOf(1, at('own'), { workedIn: ['own', 'pushed', 'here', 'theirs', 'old', 'done', 'gone', 'base'] }), group: 'idle' } as ListRow;
  const worktrees = [tree('own'), tree('pushed'), tree('here'), tree('theirs'), tree('old', { lastCommitAt: 1 }), tree('done'), tree('gone', { missing: true }), tree('base'), tree('never')];
  const activity = new Map([
    ['own', read()],
    ['done', read()],
    ['base', read({ onBase: true, uncommitted: 2 })],
    ['here', read({ commits: commits(1), unpushed: 1 })],
    ...['pushed', 'theirs', 'old', 'gone', 'never'].map((id) => [id, read({ commits: commits(1) })] as const),
  ]);
  const monitor = monitorOf({ worktrees, activity, sessions: [row, sessionOf(2, at('theirs'))] });
  expect(leftBy(row, monitor).map(({ id, left }) => [id, left.is])).toEqual([['here', 'here'], ['pushed', 'pushed'], ['own', 'nothing']]);
  // A folder it only ran a command in is not its own.
  expect(leftBy({ ...row, workedIn: [], agent: { ...row.agent, isVisitor: true } }, monitor)).toEqual([]);
});

it('shows the files of the worktree whose every file is known by name, and of one with files not committed before it', () => {
  const row = { ...sessionOf(1, { worktreeId: 'joined' }, { workedIn: ['joined', 'small', 'open'] }), group: 'idle' } as ListRow;
  const joined = read({ commits: commits(2), unpushed: 2, committedCount: 902, committedFiles: ['a.ts'] });
  const small = read({ commits: commits(1), committedCount: 1, committedFiles: ['src/b.ts'] });
  const open = read({ uncommitted: 2, files: [{ path: 'src/c.ts', changedAt: 5, isNew: false }], removedFiles: ['src/d.ts'] });
  const of = (ids: Record<string, WorktreeActivity>) => filesOf(leftBy(row, monitorOf({ worktrees: Object.keys(ids).map((id) => tree(id)), activity: new Map(Object.entries(ids)) })));
  expect(of({ joined, small })?.tree.id).toBe('small');
  expect(of({ joined })).toMatchObject({ count: 902, files: [{ path: 'a.ts' }] });
  expect(of({ joined, small, open })).toMatchObject({ count: 2, files: [{ path: 'src/c.ts', atMs: 5000 }, { path: 'src/d.ts', atMs: null }] });
  expect(filesOf([])).toBeNull();
});

it('puts files under the folder at the top, the largest first', () => {
  const files = ['src/a/b.ts', 'README.md', 'src/c.ts', 'docs/d.md'].map((path) => ({ path, atMs: null }));
  expect(byFolder(files).map(({ folder, files: held }) => [folder, held.length])).toEqual([['src', 2], ['', 1], ['docs', 1]]);
});

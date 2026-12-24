import { expect, it } from 'vitest';

import type { WorktreeActivity, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

import { lastCommitOf, leftFilesOf, startCommand } from './left-behind';

const AT = 1_766_000_000;
const worktree = (id: string, patch: Partial<WorktreeRow> = {}): WorktreeRow => ({
  id, path: `/repo/${id}`, branch: `feat/${id}`, head: 'abc', mainCheckout: id === 'main', missing: false, standing: 'ahead', ahead: 0,
  lastCommitAt: AT, lastCommitAuthor: null, lock: null, acpAgents: [], agentProcesses: [], ...patch,
});
const read = (patch: Partial<WorktreeActivity> = {}): WorktreeActivity => ({
  stamp: 's', commits: [], onBase: true, uncommitted: 0, latestFile: null, files: [], removedFiles: [], readAtMs: 0, behind: 0, unpushed: 0, committedFiles: [], committedCount: 0, whole: true, ...patch,
});
const trees = [worktree('main'), worktree('few'), worktree('many')];

it('names the main checkout\'s files with what happened to each, and counts the other worktrees most first', () => {
  const files = [{ path: 'a.md', changedAt: AT, isNew: true }, ...Array.from({ length: 6 }, (_, at) => ({ path: `${at}.ts`, changedAt: AT, isNew: false }))];
  const left = leftFilesOf(trees, new Map([
    ['main', read({ uncommitted: 9, files, removedFiles: ['gone.ts', 'gone-too.ts'] })],
    ['few', read({ uncommitted: 1 })],
    ['many', read({ uncommitted: 3 })],
  ]));
  expect(left).toMatchObject({ status: 'read', count: 9, elsewhere: [{ branch: 'feat/many', count: 3 }, { branch: 'feat/few', count: 1 }] });
  expect(left.rows).toHaveLength(8);
  expect([left.rows[0], left.rows[1], left.rows[7]]).toEqual([
    { path: 'a.md', change: 'added' }, { path: '0.ts', change: 'changed' }, { path: 'gone.ts', change: 'removed' },
  ]);
});

it('says nothing of the files until every worktree answered, and tells an unread one from an empty one', () => {
  expect(leftFilesOf(trees, new Map([['main', read()]])).status).toBe('reading');
  expect(leftFilesOf([worktree('main'), worktree('few', { missing: true })], new Map([['main', read()]])).status).toBe('read');
  expect(leftFilesOf([worktree('main')], new Map([['main', read({ uncommitted: null })]])).status).toBe('unread');
});

it('gives the last commit its subject only when that commit was read', () => {
  const commits = [{ hash: 'a', subject: 'feat: one', at: AT }];
  expect(lastCommitOf(trees, new Map([['main', read({ commits })]]))).toEqual({ atMs: AT * 1000, subject: 'feat: one' });
  expect(lastCommitOf(trees, new Map([['main', read({ commits: [{ ...commits[0]!, at: AT - 9 }] })]]))).toEqual({ atMs: AT * 1000, subject: null });
  expect(lastCommitOf([], new Map())).toBeNull();
});

it.each([
  ['/Users/me/dev/shop', 'cd ~/dev/shop && claude'],
  ['/Users/me/dev/2026 하반기/shop', "cd ~/'dev/2026 하반기/shop' && claude"],
  ["/srv/it's $HOME", "cd '/srv/it'\\''s $HOME' && claude"],
  ['/Users/me', 'cd ~ && claude'],
])('writes %s so a shell goes there', (folder, command) => {
  expect(startCommand(folder, 'claude')).toBe(command);
});

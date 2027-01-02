import { expect, it } from 'vitest';

import { changesOf, fileOf, NONE_LEFT_OUT, requestOf } from '@/tests/helpers/agent-changes';

import { undoOf } from './task-undo';

const startedAt = Date.parse('2026-12-31T01:00:00.000Z');
const task = { id: 'task-1', folder: '/work/shop-tax', startedAt };
const undone = { id: 'back-1', at: null, folder: '/work/shop-tax', files: ['a.ts', 'b.ts'], requests: ['first'], bringsBack: false, isTakenBack: false };

it('counts the files of this task alone that are kept and still stand', () => {
  const changes = changesOf([
    requestOf('second', { files: [fileOf('a.ts'), fileOf('huge.bin', { isKept: false })] }),
    requestOf('first', { files: [fileOf('a.ts'), fileOf('b.ts'), fileOf('c.ts', { isTakenBack: true })] }),
    requestOf('spent', { files: [fileOf('d.ts', { isTakenBack: true })] }),
    requestOf('other', { task: 'task-2', folder: '/work/shop-fix', files: [fileOf('e.ts')] }),
  ]);
  expect(undoOf(task, changes)).toEqual({ requests: ['second', 'first'], files: ['a.ts', 'b.ts'], alsoWritten: [], unsure: [], undone: null });
});

it('takes what was asked before a restart for this task, and not what an earlier task left in a folder of that name', () => {
  const before = { task: 'id-before-the-restart', taskTitle: null };
  const changes = changesOf([
    requestOf('before', before),
    requestOf('listed-elsewhere', { ...before, taskTitle: 'Another task' }),
    requestOf('another-folder', { ...before, folder: '/work/shop-fix' }),
    requestOf('earlier-task', { ...before, askedAt: '2026-12-30T01:00:00.000Z' }),
  ]);
  expect(undoOf(task, changes).requests).toEqual(['before']);
});

it('leaves out a request whose worktree is gone, since its undo would change the open folder', () => {
  expect(undoOf(task, changesOf([requestOf('first', { folder: null })])).requests).toEqual([]);
});

it('offers the last undo of this task that still stands', () => {
  const first = requestOf('first', { files: [fileOf('a.ts', { isTakenBack: true })] });
  const other = requestOf('other', { task: 'task-2' });
  expect(undoOf(task, changesOf([first, other], [{ ...undone, id: 'back-2', requests: ['other'] }, { ...undone, id: 'back-3', bringsBack: true }, undone])).undone).toEqual({ id: 'back-1', files: 2 });
  expect(undoOf(task, changesOf([first], [{ ...undone, isTakenBack: true }])).undone).toBeNull();
});

it('names once what another task left the same text in, unless a later change of it can be undone', () => {
  const also = (...paths: string[]) => ({ ...NONE_LEFT_OUT, alsoWritten: paths.map((path) => ({ path, by: ['other'] })) });
  const changes = changesOf([
    requestOf('second', { files: [fileOf('b.ts')], notToldApart: also('a.ts') }),
    requestOf('first', { files: [], notToldApart: also('a.ts', 'b.ts') }),
    requestOf('other', { task: 'task-2', folder: '/work/shop-fix', notToldApart: also('c.ts') }),
  ]);
  expect(undoOf(task, changes)).toMatchObject({ files: ['b.ts'], alsoWritten: [{ path: 'a.ts', by: ['other'] }] });
});

it('names once what the person may have written, unless a later change of it can be undone', () => {
  const unsure = (...paths: string[]) => ({ ...NONE_LEFT_OUT, unsure: paths });
  const changes = changesOf([
    requestOf('second', { files: [fileOf('b.ts')], notToldApart: unsure('a.ts') }),
    requestOf('first', { files: [], notToldApart: unsure('a.ts', 'b.ts') }),
    requestOf('other', { task: 'task-2', folder: '/work/shop-fix', notToldApart: unsure('c.ts') }),
  ]);
  expect(undoOf(task, changes)).toMatchObject({ files: ['b.ts'], unsure: ['a.ts'] });
});

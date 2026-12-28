import { describe, expect, it } from 'vitest';

import type { WorktreeActivity, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

import { changedWorksOf, keptInPlace } from './changed-works';
import { sessionOf } from './monitor.fixture';

const tree = (id: string, missing = false) => ({ id, path: `/repo/${id}`, branch: id, missing }) as unknown as WorktreeRow;
const read = (...files: [path: string, changedAt: number | null][]) => ({ uncommitted: files.length, files: files.map(([path, changedAt]) => ({ path, changedAt, isNew: false })) }) as unknown as WorktreeActivity;
const at = (number: number, worktreeId: string, endedAtMs: number | null = null) => sessionOf(number, { worktreeId }, { endedAtMs });

describe('changedWorksOf', () => {
  const trees = [tree('old'), tree('a'), tree('b'), tree('clean'), tree('gone', true)];
  const activity = new Map([['old', read(['z.ts', 90])], ['a', read(['a.ts', 10])], ['b', read(['b.ts', 20], ['c.ts', 30], ['d.ts', null])], ['clean', read()]]);

  it('puts worktrees with a session at work first, each half from the newest change on, and leaves out what is clean or gone', () => {
    const { works, order } = changedWorksOf(trees, activity, [at(1, 'a'), at(2, 'b'), at(3, 'old', 5)]);
    expect(order).toEqual(['b', 'a', 'old']);
    expect(works.get('b')).toMatchObject({ uncommitted: 3, latest: { path: 'c.ts', atMs: 30_000 }, session: { number: 2 } });
    expect(works.get('old')?.session, 'an ended session is at work nowhere').toBeNull();
  });

  it('lists a half only once every worktree of it is read', () => {
    const without = (id: string) => new Map([...activity].filter(([key]) => key !== id));
    expect(changedWorksOf(trees, without('clean'), [at(1, 'a'), at(2, 'b')]).order).toEqual(['b', 'a']);
    expect(changedWorksOf(trees, without('a'), [at(1, 'a'), at(2, 'b')]).order).toEqual([]);
  });
});

describe('keptInPlace', () => {
  it('adds at the end while there is room, and neither moves nor drops a row on show', () => {
    const kept = keptInPlace([], ['a', 'b'], 3);
    expect(kept).toEqual(['a', 'b']);
    expect(keptInPlace(kept, ['d', 'c', 'b'], 3)).toEqual(['a', 'b', 'd']);
    expect(keptInPlace(kept, ['b'], 3), 'nothing new is the same list').toBe(kept);
  });
});

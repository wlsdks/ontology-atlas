import { describe, expect, it } from 'vitest';

import type { WorktreeActivity, WorktreeRow } from '../tauri-work-status';
import type { RegisteredSession } from './session-registry';
import { worktreeGroupsOf } from './worktree-groups';

const tree = (id: string, over: Partial<WorktreeRow> = {}): WorktreeRow => ({
  id, path: `/sample/${id}`, branch: `feat/${id}`, head: 'abc1234', mainCheckout: false, missing: false, standing: 'noCommits', ahead: 0,
  lastCommitAt: null, lastCommitAuthor: null, lock: null, agentProcesses: [], ...over,
});
const files = (uncommitted: number | null) => ({ uncommitted }) as WorktreeActivity;
const session = (number: number, worktreeId: string, worktreeIds: string[] = [worktreeId], endedAtMs: number | null = null) =>
  ({ key: `k${number}`, number, endedAtMs, agent: { worktreeId, worktreeIds } }) as RegisteredSession;

/** Each group as `id:what is left`. */
function shape(trees: WorktreeRow[], activity: Record<string, WorktreeActivity>, sessions: RegisteredSession[] = []) {
  return Object.fromEntries(worktreeGroupsOf(trees, new Map(Object.entries(activity)), sessions).map(({ key, lines }) => [key, lines.map(({ worktree, left }) => `${worktree.id}:${left.kind}`)]));
}

describe('worktreeGroupsOf', () => {
  it('calls a worktree unfinished for files or for commits, even once its branch is merged', () => {
    const ahead = { standing: 'ahead', ahead: 2 } as const;
    const merged = { standing: 'merged' } as const;
    expect(shape(
      [tree('main', { mainCheckout: true, standing: 'base' }), tree('commits', ahead), tree('done', merged), tree('late', merged), tree('fresh')],
      { main: files(0), commits: files(0), done: files(0), late: files(3), fresh: files(0) },
    )).toEqual({ unfinished: ['late:files', 'commits:commits'], unchanged: ['main:nothing', 'fresh:nothing'], merged: ['done:nothing'] });
  });

  it('calls a squashed branch merged, whose commits the base has not, until it holds an edit', () => {
    const squashed = { standing: 'ahead', ahead: 2 } as const;
    const inBase = (uncommitted: number, isIn: boolean | null) => ({ uncommitted, inBase: isIn }) as WorktreeActivity;
    expect(shape(
      [tree('squashed', squashed), tree('edited', squashed), tree('not-found', squashed), tree('not-told', squashed)],
      { squashed: inBase(0, true), edited: inBase(1, true), 'not-found': inBase(0, false), 'not-told': inBase(0, null) },
    )).toEqual({ unfinished: ['edited:files', 'not-found:commits', 'not-told:commits'], merged: ['squashed:nothing'] });
  });

  it('never calls a worktree unchanged when Git did not answer', () => {
    expect(shape([tree('failed'), tree('lost', { standing: 'unknown', ahead: null })], { failed: files(null), lost: files(0) })).toEqual({ unfinished: ['failed:unread', 'lost:unread'] });
    expect(shape([tree('soon'), tree('gone', { missing: true })], {})).toEqual({ unchanged: ['soon:reading', 'gone:missing'] });
  });

  it('names the session at home and the one that only sends a subagent, by number, and no session that ended', () => {
    const [group] = worktreeGroupsOf([tree('a')], new Map([['a', files(1)]]), [session(1, 'b', ['b', 'a']), session(2, 'a'), session(3, 'a', ['a'], 5)]);
    expect(group.lines[0].sessions.map(({ session: { number }, home }) => [number, home])).toEqual([[1, false], [2, true]]);
  });

  it('keeps a row in place while its count changes', () => {
    const trees = [tree('c'), tree('a'), tree('b')];
    const sessions = [session(1, 'a'), session(2, 'b')];
    const order = (counts: [number, number, number]) => shape(trees, { c: files(counts[0]), a: files(counts[1]), b: files(counts[2]) }, sessions);
    expect(order([1, 2, 3])).toEqual({ unfinished: ['a:files', 'b:files', 'c:files'] });
    expect(order([30, 20, 1])).toEqual(order([1, 2, 3]));
  });
});

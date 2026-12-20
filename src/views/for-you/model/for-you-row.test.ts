import { describe, expect, it } from 'vitest';

import type { HarnessImproveProposal } from '@/shared/lib/harness-improve/tauri-harness-improve';

import { forYouGroups, forYouHead, forYouRowKey, sharedSince, waitAge, type ForYouAskRow, type ForYouSessionRow } from './for-you-row';
import { askRowsOf, sessionRowsOf, vaultRowsOf, workingWorktreesOf } from './use-for-you-sources';

const ask = (key: string, since: number): ForYouAskRow => ({
  kind: 'ask', key, agent: 'Claude', action: 'execute', target: null, request: null, since, door: { to: '/$locale/topology/' },
});
const session = (worktreeId: string, firstSeenMs: number): ForYouSessionRow => ({
  kind: 'session', worktreeId, worktree: worktreeId, state: 'approval', firstSeenMs,
});
const proposal = { kind: 'longSession', triggerAtMs: 500 } as HarnessImproveProposal;

describe('For you rows', () => {
  it('puts the longest stopped agent first, then kept concepts and questions by concept, then Harness', () => {
    const groups = forYouGroups({
      asks: [ask('a', 300), ask('b', 100)],
      sessions: [session('w', 200)],
      kept: [{ kind: 'kept', slug: 'b/kept', note: null, questions: [], name: null, domain: null }],
      questions: [
        { kind: 'question', slug: 'c/two', line: 9, statement: 'Later?', name: null, domain: null },
        { kind: 'question', slug: 'a/one', line: 3, statement: 'First?', name: null, domain: null },
        { kind: 'question', slug: 'c/two', line: 2, statement: 'Earlier?', name: null, domain: null },
      ],
      proposals: [proposal],
    });
    expect(groups.stopped.map(forYouRowKey)).toEqual(['ask:b', 'session:w', 'ask:a']);
    expect(groups.questions.map(forYouRowKey)).toEqual([
      'kept:b/kept',
      'question:a/one:3:First?',
      'question:c/two:2:Earlier?',
      'question:c/two:9:Later?',
    ]);
    expect(groups.harness.map(forYouRowKey)).toEqual(['harness:longSession']);
  });

  it("keeps a kept document's questions in its row, never as rows of their own", () => {
    const rows = vaultRowsOf({
      kept: [{ slug: 'k', note: 'Two readings disagree.', questions: [{ line: 4, statement: 'Which owner?' }, { line: 7, statement: 'Which date?' }], name: 'Kept', domain: null }],
      questions: [{ slug: 'q', line: 2, statement: 'Is it cached?', name: null, domain: 'Shop' }],
    });
    const groups = forYouGroups({
      asks: [],
      sessions: [],
      kept: rows.flatMap((row) => (row.kind === 'kept' ? [row] : [])),
      // A reader that also listed a kept document's question still draws one row for that document.
      questions: [...rows.flatMap((row) => (row.kind === 'question' ? [row] : [])), { kind: 'question', slug: 'k', line: 4, statement: 'Which owner?', name: null, domain: null }],
      proposals: [],
    });
    expect(groups.questions.map(forYouRowKey)).toEqual(['kept:k', 'question:q:2:Is it cached?']);
    expect(groups.questions[0]).toMatchObject({ questions: ['Which owner?', 'Which date?'] });
  });

  it('heads the page with every row by kind, and the oldest decision with a start', () => {
    const groups = forYouGroups({ asks: [ask('a', 1_000)], sessions: [], kept: [{ kind: 'kept', slug: 'k', note: null, questions: [], name: null, domain: null }], questions: [], proposals: [] });
    // A stopped agent says its own wait; a document has no start, so no decision is aged.
    expect(forYouHead(groups, 61_000)).toEqual({ count: 2, stopped: 1, questions: 0, kept: 1, harness: 0, longestMs: null });
    expect(forYouHead(forYouGroups({ asks: [], sessions: [], kept: [], questions: [], proposals: [] }), 0)).toMatchObject({ count: 0, longestMs: null });
  });

  it('gives a group one start only when two or more rows began on one day', () => {
    const day = (ms: number) => String(Math.floor(ms / 86_400_000));
    const at = (since: number) => ask(String(since), since);
    expect(sharedSince([at(1_000), at(5_000)], day)).toBe(1_000);
    expect(sharedSince([at(1_000), at(90_000_000)], day)).toBeNull();
    expect(sharedSince([at(1_000)], day)).toBeNull();
  });

  it('says a wait in the largest whole unit', () => {
    expect(waitAge(20_000, 'en')).toBe('1 minute');
    expect(waitAge(3 * 3_600_000 + 5, 'en')).toBe('3 hours');
    expect(waitAge(3 * 86_400_000, 'en')).toBe('3 days');
  });

  it("lists only this folder's asks that say what they want and where they wait", () => {
    const door = { to: '/$locale/library/' } as const;
    const waits = new Map([
      ['here', { agent: 'Codex', folderName: 'f', since: 5, folderRoot: '/f', ask: { action: 'edit' as const, target: 'a.md' }, request: 'Tidy', door }],
      ['elsewhere', { agent: 'Codex', folderName: 'g', since: 5, folderRoot: '/g', ask: { action: 'edit' as const, target: 'a.md' }, request: null, door }],
      ['unsaid', { agent: 'Codex', folderName: 'f', since: 5 }],
    ]);
    expect(askRowsOf(waits, '/f')).toEqual([{ kind: 'ask', key: 'here', agent: 'Codex', action: 'edit', target: 'a.md', request: 'Tidy', since: 5, door }]);
    expect(askRowsOf(waits, null)).toEqual([]);
  });

  it('keeps when a session was first seen waiting, and forgets it once it stops', () => {
    const seen = new Map<string, number>();
    const worktrees = [{ id: 'w1', path: '/repo/.claude/worktrees/feat-a' }] as never;
    const waiting = [{ worktreeId: 'w1', pid: 9, state: 'waitingApproval' as const }];
    expect(sessionRowsOf(waiting, worktrees, 100, seen)).toEqual([{ kind: 'session', worktreeId: 'w1', worktree: 'feat-a', state: 'approval', firstSeenMs: 100 }]);
    expect(sessionRowsOf(waiting, worktrees, 900, seen)[0]?.firstSeenMs).toBe(100);
    expect(sessionRowsOf([{ ...waiting[0]!, state: 'working' as const }], worktrees, 1_000, seen)).toEqual([]);
    expect(seen.size).toBe(0);
  });

  it('names each worktree with a session working once, and none that only waits', () => {
    const worktrees = [{ id: 'w1', path: '/repo/main-4' }, { id: 'w2', path: '/repo/.claude/worktrees/feat-a' }] as never;
    const rows = [
      { worktreeId: 'w1', pid: 1, state: 'working' as const },
      { worktreeId: 'w1', pid: 2, state: 'working' as const },
      { worktreeId: 'w2', pid: 3, state: 'waitingAnswer' as const },
    ] as never;
    expect(workingWorktreesOf(rows, worktrees)).toEqual(['main-4']);
  });
});

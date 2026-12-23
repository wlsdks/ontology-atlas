import { describe, expect, it } from 'vitest';

import type { HarnessImproveProposal } from '@/shared/lib/harness-improve/tauri-harness-improve';

import { CARD_READING_MAX, forYouGroups, forYouHead, forYouRowKey, opensAsSheet, sharedSince, waitAge, type ForYouAskRow, type ForYouQuestionRow, type ForYouSessionRow } from './for-you-row';
import { askRowsOf, sessionReadOf, sessionRowsOf, vaultRowsOf, workingWorktreesOf } from './use-for-you-sources';
import { withCommandReads } from './use-whole-commands';

const ask = (key: string, since: number): ForYouAskRow => ({
  kind: 'ask', key, agent: 'Claude', action: 'execute', target: null, command: null, cwd: null, path: null, answer: 'there', request: null, since, door: { to: '/$locale/topology/' },
});
const session = (worktreeId: string, firstSeenMs: number): ForYouSessionRow => ({
  kind: 'session', worktreeId, worktree: worktreeId, branch: null, path: null, state: 'approval', firstSeenMs,
});
const proposal = { kind: 'longSession', triggerAtMs: 500 } as HarnessImproveProposal;

describe('For you rows', () => {
  it('puts the longest stopped agent first, then kept concepts and questions by concept, then Harness', () => {
    const groups = forYouGroups({
      asks: [ask('a', 300), ask('b', 100)],
      sessions: [session('w', 200)],
      kept: [{ kind: 'kept', slug: 'b/kept', note: null, questions: [], name: null, domain: null, document: null }],
      questions: [
        { kind: 'question', slug: 'c/two', line: 9, statement: 'Later?', name: null, domain: null, document: null },
        { kind: 'question', slug: 'a/one', line: 3, statement: 'First?', name: null, domain: null, document: null },
        { kind: 'question', slug: 'c/two', line: 2, statement: 'Earlier?', name: null, domain: null, document: null },
      ],
      proposals: [proposal],
    });
    expect(groups.stopped.map(forYouRowKey)).toEqual(['ask:b', 'session:w', 'ask:a']);
    expect(groups.questions.map(forYouRowKey)).toEqual([
      'kept:b/kept',
      'question:a/one:First?',
      'question:c/two:Earlier?',
      'question:c/two:Later?',
    ]);
    expect(groups.harness.map(forYouRowKey)).toEqual(['harness:longSession']);
  });

  it("keeps a kept document's questions in its row, never as rows of their own", () => {
    const rows = vaultRowsOf({
      kept: [{ slug: 'k', note: 'Two readings disagree.', questions: [{ line: 4, statement: 'Which owner?' }, { line: 7, statement: 'Which date?' }], name: 'Kept', domain: null }],
      questions: [{ slug: 'q', line: 2, statement: 'Is it cached?', name: null, domain: 'Shop' }],
      documents: [],
    });
    const groups = forYouGroups({
      asks: [],
      sessions: [],
      kept: rows.flatMap((row) => (row.kind === 'kept' ? [row] : [])),
      // A reader that also listed a kept document's question still draws one row for that document.
      questions: [...rows.flatMap((row) => (row.kind === 'question' ? [row] : [])), { kind: 'question', slug: 'k', line: 4, statement: 'Which owner?', name: null, domain: null, document: null }],
      proposals: [],
    });
    expect(groups.questions.map(forYouRowKey)).toEqual(['kept:k', 'question:q:Is it cached?']);
    expect(groups.questions[0]).toMatchObject({ questions: [{ line: 4, statement: 'Which owner?' }, { line: 7, statement: 'Which date?' }] });
  });

  it('keeps a question the same row when its line moves, and two of the same words apart', () => {
    const read = (...lines: number[]) => vaultRowsOf({
      kept: [], questions: lines.map((line) => ({ slug: 'q', line, statement: 'Is it cached?', name: null, domain: null })), documents: [],
    }).map(forYouRowKey);
    expect(read(9)).toEqual(read(2));
    expect(new Set(read(2, 9)).size).toBe(2);
  });

  it('says a question is the last open line of its document only when nothing else stays open there', () => {
    const document = (unverified: { line: number; statement: string }[]) => ({ slug: 'q', definition: null, excludes: [], includes: [], unverified, path: null, readingChars: 0 });
    const asked = (line: number) => ({ slug: 'q', line, statement: `Question ${line}?`, name: null, domain: null });
    const lastOpen = (questions: number[], unverified: { line: number; statement: string }[] = []) =>
      vaultRowsOf({ kept: [], questions: questions.map(asked), documents: [document(unverified)] }).map((row) => row.kind === 'question' && row.lastOpen);
    expect(lastOpen([2])).toEqual([true]);
    expect(lastOpen([2, 3])).toEqual([false, false]);
    expect(lastOpen([2], [{ line: 5, statement: 'Not run.' }])).toEqual([false]);
  });

  it('gives each row its document, and none to a row whose document the read no longer holds', () => {
    const document = { slug: 'q', definition: 'What it is.', excludes: [], includes: [], unverified: [], path: null, readingChars: 11 };
    const rows = vaultRowsOf({
      kept: [{ slug: 'k', note: null, questions: [], name: null, domain: null }],
      questions: [{ slug: 'q', line: 2, statement: 'Is it cached?', name: null, domain: null }],
      documents: [document],
    });
    expect(rows.map((row) => row.document)).toEqual([null, document]);
  });

  it('opens a question on the whole sheet only when its document reads past a card', () => {
    const reading = (readingChars: number): ForYouQuestionRow => ({
      kind: 'question', slug: 'q', line: 2, statement: 'Is it cached?', name: null, domain: null,
      document: { slug: 'q', definition: 'What it is.', excludes: [], includes: [], unverified: [], path: null, readingChars },
    });
    expect(opensAsSheet(reading(CARD_READING_MAX))).toBe(false);
    expect(opensAsSheet(reading(CARD_READING_MAX + 1))).toBe(true);
    expect(opensAsSheet({ ...reading(0), document: null })).toBe(false);
  });

  it('heads the page with every row by kind, and the oldest decision with a start', () => {
    const groups = forYouGroups({ asks: [ask('a', 1_000)], sessions: [], kept: [{ kind: 'kept', slug: 'k', note: null, questions: [], name: null, domain: null, document: null }], questions: [], proposals: [] });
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
    expect(askRowsOf(waits, '/f')).toEqual([{ kind: 'ask', key: 'here', agent: 'Codex', action: 'edit', target: 'a.md', command: null, cwd: null, path: null, answer: 'there', request: 'Tidy', since: 5, door }]);
    const run = { action: 'execute' as const, target: 'Build', cwd: '/f/app' };
    expect(askRowsOf(new Map([['run', { ...waits.get('here')!, ask: run } as never]]), '/f')[0]).toMatchObject({ command: null, cwd: '/f/app', answer: 'there' });
    const command = { ...waits.get('here')!, ask: run, answer: { kind: 'command' as const, command: 'pnpm build', cwd: '/f/app' } };
    expect(askRowsOf(new Map([['run', command as never]]), '/f')[0]).toMatchObject({ command: 'pnpm build', cwd: '/f/app', answer: 'reading' });
    const outside = { ...waits.get('here')!, answer: { kind: 'outsideAccess' as const, path: '/etc/hosts' } };
    expect(askRowsOf(new Map([['read', outside as never]]), '/f')[0]).toMatchObject({ path: '/etc/hosts', answer: 'here' });
    expect(askRowsOf(waits, null)).toEqual([]);
  });

  it('answers a command here only once Rust read it whole, and never one its conversation must answer', () => {
    const rows = [
      { ...ask('unread', 1), command: 'a', answer: 'reading' as const },
      { ...ask('whole', 1), command: 'b', answer: 'reading' as const },
      { ...ask('cut', 1), command: 'c', answer: 'reading' as const },
      ask('write', 1),
    ];
    expect(withCommandReads(rows, new Map([['b', true], ['c', false]])).map((row) => row.answer)).toEqual(['reading', 'here', 'there', 'there']);
  });

  it('keeps when a session was first seen waiting, and forgets it once it stops', () => {
    const seen = new Map<string, number>();
    const worktrees = [{ id: 'w1', path: '/repo/.claude/worktrees/feat-a', branch: 'feat/a' }] as never;
    const waiting = [{ worktreeId: 'w1', pid: 9, state: 'waitingApproval' as const }];
    expect(sessionRowsOf(waiting, worktrees, 100, seen)).toEqual([{ kind: 'session', worktreeId: 'w1', worktree: 'feat-a', branch: 'feat/a', path: '/repo/.claude/worktrees/feat-a', state: 'approval', firstSeenMs: 100 }]);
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

describe('the session list as a source', () => {
  it('counts a computer without Claude Code as nothing waiting, never as a failed read', () => {
    expect(sessionReadOf('notFound')).toBe('none');
    expect(sessionReadOf('off')).toBe('none');
    expect(sessionReadOf('noSession')).toBe('read');
    expect(sessionReadOf('timedOut')).toBe('failed');
    expect(sessionReadOf('unknownForm')).toBe('failed');
  });
});

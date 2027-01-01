import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { clearArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { buildRecheck, type Recheck } from './recheck';
import { useRecheckBoard } from './use-recheck-board';

const git = vi.hoisted(() => ({ causes: vi.fn(), commit: vi.fn(), undo: vi.fn(), state: vi.fn(), look: vi.fn(), uncommitted: vi.fn() }));
/** The documents marked on the branch checked out, and how often Git was looked at. */
const branch = vi.hoisted(() => ({ marks: new Set<string>(), look: 0 }));
const own = vi.hoisted(() => ({ marked: new Set<string>(), session: 'vault#1' }));

vi.mock('use-intl', () => ({ useLocale: () => 'en' }));
vi.mock('@/entities/vault-session', async () => ({
  ownWrite: (await import('@/entities/vault-session/model/local-vault/own-write')).ownWrite,
  useLocalVaultActions: () => ledger,
  useLocalVaultState: () => ({ handle: { rootPath: '/vault' }, manifest: { docs: [] } }),
  useVaultSessionIdentityScope: () => own.session,
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({
  getTauriVaultRootPath: (handle: { rootPath: string }) => handle.rootPath,
}));
vi.mock('@/shared/lib/git/tauri-recheck', () => ({
  gitRecheckCauses: git.causes,
  gitRecheckCommit: async (input: unknown) => {
    const answer = await git.commit(input);
    if (answer.outcome === 'committed') for (const path of answer.written) branch.marks.add(path);
    return answer;
  },
  gitRecheckState: git.state,
  gitUncommittedPaths: git.uncommitted,
  gitRecheckUndo: async (input: unknown) => {
    const answer = await git.undo(input);
    for (const path of answer.undone) branch.marks.delete(path);
    return answer;
  },
}));

const stale = vi.hoisted(() => ({ notes: new Map<string, object>(), isRead: true }));
vi.mock('./use-stale-notes', () => ({ useStaleNotes: (isNeeded: boolean) => (isNeeded ? stale : { notes: null, isRead: false }) }));
vi.mock('@/shared/lib/open-vault/git-look', () => ({ lookAtGitAgain: git.look, useGitLook: () => branch.look, isPastLook: (asked: number) => asked !== branch.look }));

const turn = vi.hoisted(() => ({ wait: null as unknown }));
vi.mock('@/shared/lib/git/repository/turn-wait', () => ({ useTurnWait: () => turn.wait }));

const disk = vi.hoisted(() => ({ read: vi.fn(async (_root: string, _path: string) => '# note') }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => ({ readTauriVaultText: disk.read }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-edit', () => ({ markEvidenceChecked: async (text: string, commit: string) => `${text} marked ${commit}` }));

type ListedRow = { document: string; source: string | null };
/** Git's state, with how the rows asked about stand at `head`. */
const stateAt = (head: string, listed?: readonly ListedRow[], subjects: readonly object[] = []) => ({
  repository: true, head, hold: null,
  ...(listed ? { standing: { changes: subjects.map((said, at) => ({ commit: String(at + 7).repeat(40), committedAt: '2026-12-10T00:00:00Z', ...said })), parts: listed.map(({ document, source }) => ({ document, source, head, codeHead: head, files: [`src/${document}`], isListed: !branch.marks.has(document), changes: subjects.map((_, change) => ({ change, path: 'src/older.rs' })) })) } } : {}),
});

const ledger = { markSelfWrite: (slug: string) => void own.marked.add(slug), unmarkSelfWrite: (slug: string) => void own.marked.delete(slug) };
beforeEach(() => {
  branch.marks.clear();
  own.marked.clear();
  own.session = 'vault#1';
  git.causes.mockReset();
  git.state.mockResolvedValue(null);
  git.uncommitted.mockReset().mockResolvedValue({ changed: [], unchecked: [] });
});

const SHA = 'a'.repeat(40);
const recheck = buildRecheck({
  locale: 'en',
  nodes: [{ id: 'capability:parser', title: 'Parser', kind: 'capability', projectIds: [], evidenceIds: ['capabilities/parser'] }] as never,
  reviewRows: [],
  stalePaths: new Map([['capability:parser', { path: 'src/parse.rs', gone: false, commit: SHA, changedAt: '2026-12-16T05:02:00Z' }]]),
});

/** The press made on `scope`, by its id. */
const pressOn = (board: ReturnType<typeof useRecheckBoard>, scope: string) => Object.entries(board.presses).find(([, press]) => press.scope === scope);

const reviews = { busy: false, marks: {}, undoing: new Set<string>(), confirm: vi.fn(), release: vi.fn(), undo: vi.fn(), undoable: () => false };

describe('useRecheckBoard', () => {
  it('says the commits behind the rows could not be read, instead of rows that simply have none', async () => {
    git.causes.mockRejectedValue(new Error('git refused'));
    const { result } = renderHook(() => useRecheckBoard(recheck, reviews, true));
    await waitFor(() => expect(result.current.readingCauses).toBe(false));
    expect(result.current.causesUnread).toBe(true);
  });

  it('gives a row every commit since its last check and each file that changed, the one it is told by first', async () => {
    git.causes.mockResolvedValue([]);
    git.state.mockImplementation(async (_root: string, listed?: readonly ListedRow[]) => stateAt('d'.repeat(40), listed, [{ subject: 'feat: one' }, { subject: 'fix: two' }]));
    const file = (path: string, earlierNames: string[] = []) => ({ path, earlierNames, commit: SHA });
    stale.notes = new Map([['capabilities/parser', { slug: 'capabilities/parser', source: null, comparedFrom: 'e'.repeat(40), moved: [file('src/a.rs'), file('src/older.rs', ['src/old.rs'])] }]]);
    const { result } = renderHook(() => useRecheckBoard(recheck, reviews, true));
    const [row] = recheck.groups[0]!.rows;
    await waitFor(() => expect(result.current.changesOf(row!)?.areCommitsRead).toBe(true));
    const told = result.current.triage.first.groups[0]!.rows[0]!;
    const changes = result.current.changesOf(told)!;
    expect(changes.commits?.map(({ subject }) => subject)).toEqual(['feat: one', 'fix: two']);
    expect(changes.files.map(({ path }) => path)).toEqual(['src/older.rs', 'src/a.rs']);
    expect(changes.comparedFrom).toBe('e'.repeat(40));
    expect(result.current.changesOf({ ...told, pathGone: true })).toBeNull();
    stale.notes = new Map();
  });

  it('knows before a press that the default branch is checked out, and sees it switched at the next look', async () => {
    git.causes.mockResolvedValue([]);
    git.state.mockResolvedValue({ ...stateAt('d'.repeat(40)), hold: { reason: 'branch', detail: 'main' } });
    const { result, rerender } = renderHook(() => useRecheckBoard(recheck, reviews, true));
    await waitFor(() => expect(result.current.hold).toEqual({ reason: 'branch', detail: 'main' }));
    expect(git.commit).not.toHaveBeenCalled();
    git.state.mockResolvedValue(stateAt('d'.repeat(40)));
    branch.look += 1;
    rerender();
    await waitFor(() => expect(result.current.hold).toBeNull());
  });

  it('knows before a press which document holds an edit nobody committed, and sees it committed at the next look', async () => {
    git.causes.mockResolvedValue([]);
    git.uncommitted.mockResolvedValue({ changed: ['capabilities/parser.md'], unchecked: [] });
    const { result, rerender } = renderHook(() => useRecheckBoard(recheck, reviews, true));
    await waitFor(() => expect([...result.current.uncommitted]).toEqual(['capabilities/parser']));
    expect(git.uncommitted).toHaveBeenCalledWith('/vault', ['capabilities/parser.md'], [], null);
    git.uncommitted.mockResolvedValue({ changed: [], unchecked: [] });
    branch.look += 1;
    rerender();
    await waitFor(() => expect(result.current.uncommitted.size).toBe(0));
  });

  it('asks for the commits behind a row again once its document holds an edit, and again once that is committed', async () => {
    git.causes.mockResolvedValue([]);
    const commits = (...subjects: string[]) => git.state.mockImplementation(async (_root: string, listed?: readonly ListedRow[]) => stateAt('d'.repeat(40), listed, subjects.map((subject) => ({ subject }))));
    commits('feat: one');
    const { result, rerender } = renderHook(() => useRecheckBoard(recheck, reviews, true));
    const told = () => result.current.changesOf(recheck.groups[0]!.rows[0]!)?.commits?.map(({ subject }) => subject);
    await waitFor(() => expect(told()).toEqual(['feat: one']));
    commits('feat: one', 'fix: older');
    git.uncommitted.mockResolvedValue({ changed: ['capabilities/parser.md'], unchecked: [] });
    branch.look += 1;
    rerender();
    await waitFor(() => expect(told()).toEqual(['feat: one', 'fix: older']));
    commits('feat: one');
    git.uncommitted.mockResolvedValue({ changed: [], unchecked: [] });
    branch.look += 1;
    rerender();
    await waitFor(() => expect(told()).toEqual(['feat: one']));
  });

  it('reads as known once Git answers', async () => {
    git.causes.mockResolvedValue([{ commit: SHA, subject: 'feat: parse', committedAt: '2026-12-16T05:02:00Z' }]);
    const { result } = renderHook(() => useRecheckBoard(recheck, reviews, true));
    await waitFor(() => expect(result.current.readingCauses).toBe(false));
    expect(result.current.causesUnread).toBe(false);
  });

  const listOf = (...commits: string[]) => buildRecheck({
    locale: 'en',
    nodes: commits.map((commit) => ({ id: `capability:${commit[0]}`, title: commit[0], kind: 'capability', projectIds: [], evidenceIds: [`capabilities/${commit[0]}`] })) as never,
    reviewRows: [],
    stalePaths: new Map(commits.map((commit) => [`capability:${commit[0]}`, { path: `src/${commit[0]}.rs`, gone: false, commit, changedAt: '2026-12-16T05:02:00Z' }])),
  });
  const [B, C] = ['b'.repeat(40), 'c'.repeat(40)];
  const named = async (_root: string, commits: readonly string[]) => commits.map((commit) => ({ commit, subject: `feat: ${commit[0]}`, committedAt: '2026-12-16T05:02:00Z' }));
  const groupsOf = (board: ReturnType<typeof useRecheckBoard>) => board.triage.first.groups.map((group) => `${group.kind} ${group.title ?? ''}`.trim());

  it('keeps every row in its group when the list changes, and asks Git only about a commit it does not know', async () => {
    git.causes.mockImplementation(named);
    const { result, rerender } = renderHook(({ list }) => useRecheckBoard(list, reviews, true), { initialProps: { list: listOf(SHA, B) } });
    expect(result.current.ungrouped).toBe(true);
    await waitFor(() => expect(result.current.readingCauses).toBe(false));
    expect(groupsOf(result.current)).toEqual(['change a', 'change b']);
    expect(result.current.ungrouped).toBe(false);
    rerender({ list: listOf(B) });
    expect(groupsOf(result.current)).toEqual(['change b']);
    expect(result.current.readingCauses).toBe(false);
    expect(git.causes).toHaveBeenCalledTimes(1);
    rerender({ list: listOf(B, C) });
    expect(groupsOf(result.current)).toEqual(['change b', 'other']);
    expect(result.current.ungrouped).toBe(false);
    await waitFor(() => expect(groupsOf(result.current)).toEqual(['change b', 'change c']));
    expect(git.causes).toHaveBeenLastCalledWith('/vault', [C]);
  });

  it('asks Git once what an equal list stands on, though the list comes again before the answer', async () => {
    git.causes.mockImplementation(named);
    git.state.mockClear();
    let answer = () => {};
    git.state.mockImplementation((_root: string, listed?: readonly ListedRow[]) => (listed ? new Promise((resolve) => { answer = () => resolve(stateAt('d'.repeat(40), listed)); }) : Promise.resolve(null)));
    const { result, rerender } = renderHook(({ list }) => useRecheckBoard(list, reviews, true), { initialProps: { list: listOf(SHA) } });
    rerender({ list: listOf(SHA) });
    const row = listOf(SHA).groups[0].rows[0];
    expect(git.state.mock.calls.filter(([, listed]) => listed)).toHaveLength(1);
    act(() => answer());
    await waitFor(() => expect(result.current.changesOf(row)?.areCommitsRead).toBe(true));
    rerender({ list: listOf(SHA, B) });
    expect(git.state.mock.calls.filter(([, listed]) => listed)).toHaveLength(2);
  });

  it('counts a press only once the rows have stood still, so a double press never marks the next concept', async () => {
    git.causes.mockImplementation(named);
    const { result, rerender } = renderHook(({ list }) => useRecheckBoard(list, reviews, true), { initialProps: { list: listOf(SHA, B) } });
    await waitFor(() => expect(groupsOf(result.current)).toHaveLength(2));
    await waitFor(() => expect(result.current.steady).toBe(true));
    vi.useFakeTimers();
    try {
      rerender({ list: listOf(B) });
      expect(result.current.steady).toBe(false);
      git.state.mockClear();
      act(() => result.current.settle('g', listOf(B).groups[0].rows, { groupKey: 'g', tier: 'first', title: '', meta: '' }));
      expect(git.state).not.toHaveBeenCalled();
      act(() => void vi.advanceTimersByTime(500));
      expect(result.current.steady).toBe(false);
      act(() => void vi.advanceTimersByTime(200));
      expect(result.current.steady).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('lists an undone row at once, before the folder is read again, and once the reading lists it too', async () => {
    git.causes.mockImplementation(named);
    git.state.mockImplementation(async (_root: string, listed?: readonly ListedRow[]) => stateAt('d'.repeat(40), listed));
    git.commit.mockResolvedValue({ outcome: 'committed', commit: C, changedMeanwhile: [], written: ['capabilities/a.md'], restored: [], rewritten: [], detail: null, hold: null });
    git.undo.mockResolvedValue({ outcome: 'undone', commit: C, undone: ['capabilities/a.md'], skipped: [], detail: null });
    const { result, rerender } = renderHook(({ list }) => useRecheckBoard(list, reviews, true), { initialProps: { list: listOf(SHA) } });
    await waitFor(() => expect(groupsOf(result.current)).toEqual(['change a']));
    await waitFor(() => expect(result.current.steady).toBe(true));
    act(() => result.current.settle('g', listOf(SHA).groups[0].rows, { groupKey: SHA, tier: 'first', title: '', meta: '' }));
    await waitFor(() => expect(result.current.triage.total).toBe(0));
    rerender({ list: listOf() });
    act(() => result.current.undo(pressOn(result.current, 'g')![0]));
    await waitFor(() => expect(pressOn(result.current, 'g')).toBeUndefined());
    expect(result.current.triage.first.groups.map((group) => group.rows.map((row) => row.name))).toEqual([['a']]);
    rerender({ list: listOf(SHA) });
    expect(result.current.triage.total).toBe(1);
  });

  it('takes the Undo of an answer away once there is nothing left to undo, and says so', async () => {
    git.causes.mockImplementation(named);
    git.state.mockImplementation(async (_root: string, listed?: readonly ListedRow[]) => stateAt('d'.repeat(40), listed));
    git.commit.mockResolvedValue({ outcome: 'committed', commit: C, changedMeanwhile: [], written: ['capabilities/a.md'], restored: [], rewritten: [], detail: null, hold: null });
    git.undo.mockResolvedValue({ outcome: 'nothing', commit: null, undone: [], skipped: ['capabilities/a.md'], detail: null });
    const { result } = renderHook(() => useRecheckBoard(listOf(SHA), reviews, true));
    await waitFor(() => expect(result.current.steady).toBe(true));
    act(() => result.current.settle('g', listOf(SHA).groups[0].rows, { groupKey: SHA, tier: 'first', title: '', meta: '' }));
    await waitFor(() => expect(pressOn(result.current, 'g')).toBeDefined());
    const [id] = pressOn(result.current, 'g')!;
    act(() => result.current.undo(id));
    await waitFor(() => expect(pressOn(result.current, 'g')).toBeUndefined());
    expect(result.current.notices[id]).toEqual({ kind: 'nothing-to-undo' });
  });

  it('marks what Still true and its Undo write as the app’s own, and nothing they left alone', async () => {
    git.causes.mockImplementation(named);
    git.state.mockImplementation(async (_root: string, listed?: readonly ListedRow[]) => stateAt('d'.repeat(40), listed));
    const list = listOf(SHA, B);
    const { result } = renderHook(() => useRecheckBoard(list, reviews, true));
    const rows = list.groups.flatMap((group) => group.rows);
    const during: string[][] = [];
    const answer = { commit: C, changedMeanwhile: ['capabilities/b.md'], written: ['capabilities/a.md'], restored: [], rewritten: [], detail: null, hold: null };
    git.commit.mockImplementation(async () => {
      during.push([...own.marked]);
      return { ...answer, outcome: 'committed' };
    });
    const place = { groupKey: 'g', tier: 'first', title: '', meta: '' } as const;
    await waitFor(() => expect(result.current.steady).toBe(true));
    act(() => result.current.settle('g', rows, place));
    await waitFor(() => expect(pressOn(result.current, 'g')).toBeDefined());
    expect(during).toEqual([['capabilities/a', 'capabilities/b']]);
    expect([...own.marked]).toEqual(['capabilities/a']);

    own.marked.clear();
    git.undo.mockResolvedValue({ outcome: 'undone', commit: C, undone: ['capabilities/a.md'], skipped: [], detail: null });
    act(() => result.current.undo(pressOn(result.current, 'g')![0]));
    await waitFor(() => expect(pressOn(result.current, 'g')).toBeUndefined());
    expect([...own.marked]).toEqual(['capabilities/a']);

    own.marked.clear();
    git.commit.mockRejectedValue(new Error('git refused'));
    await waitFor(() => expect(result.current.steady).toBe(true));
    act(() => result.current.settle('g', rows, place));
    await waitFor(() => expect(result.current.notices.g).toMatchObject({ kind: 'refused' }));
    expect([...own.marked]).toEqual([]);
  });

  it('keeps the name of a row whose document could not be read, while it marks the others', async () => {
    git.causes.mockImplementation(named);
    git.state.mockImplementation(async (_root: string, listed?: readonly ListedRow[]) => stateAt('d'.repeat(40), listed));
    git.commit.mockResolvedValue({ outcome: 'committed', commit: C, changedMeanwhile: [], written: ['capabilities/a.md'], restored: [], rewritten: [], detail: null, hold: null });
    disk.read.mockImplementation(async (_root, path) => {
      if (path === 'capabilities/b.md') throw new Error('unreadable');
      return '# note';
    });
    const list = listOf(SHA, B);
    const { result } = renderHook(() => useRecheckBoard(list, reviews, true));
    await waitFor(() => expect(result.current.steady).toBe(true));
    act(() => result.current.settle('g', list.groups.flatMap((group) => group.rows), { groupKey: 'g', tier: 'first', title: '', meta: '' }));
    await waitFor(() => expect(pressOn(result.current, 'g')?.[1].names).toEqual(['a']));
    expect(result.current.notices.g).toEqual({ kind: 'edited', keys: [], unread: ['b'] });
    disk.read.mockImplementation(async () => '# note');
  });
});

/** Parts by name, each with the commit its row names. */
const partsAt = (commits: Record<string, string>, reviewRows: { slug: string; title: string; reason: 'changed-since-review' }[] = []): Recheck => buildRecheck({
  locale: 'en',
  nodes: Object.keys(commits).map((name) => ({ id: `capability:${name}`, title: name, kind: 'capability', projectIds: [], evidenceIds: [`capabilities/${name}`] })) as never,
  reviewRows,
  stalePaths: new Map(Object.entries(commits).map(([name, commit]) => [`capability:${name}`, { path: `src/${name}.rs`, gone: false, commit, changedAt: '2026-12-16T05:02:00Z' }])),
});

describe('what a mark covers', () => {
  const [ONE, TWO, LISTED, LATER, MARK] = ['1', '2', '3', '4', '5'].map((digit) => digit.repeat(40));
  const place = { groupKey: ONE, tier: 'first', title: '', meta: '' } as const;
  let head = LISTED;
  let subjects: { subject: string; breaking: boolean; reverts: boolean }[] = [];
  const committed = (paths: string[], extra = {}) => ({ outcome: 'committed', commit: MARK, changedMeanwhile: [], written: paths, restored: [], left: [], copy: null, rewritten: [], detail: null, hold: null, ...extra });
  const pathsOf = (input: { documents: { path: string }[] }) => input.documents.map((document) => document.path);
  beforeEach(() => {
    head = LISTED;
    subjects = [{ subject: 'feat: a', breaking: false, reverts: false }];
    git.commit.mockReset();
    git.commit.mockImplementation(async (input) => committed(pathsOf(input)));
    git.causes.mockImplementation(async (_root: string, commits: readonly string[]) => commits.map((commit) => ({ commit, subject: 'refactor: tidy', committedAt: '2026-12-16T05:02:00Z' })));
    git.state.mockReset();
    git.state.mockImplementation(async (_root: string, listed?: readonly ListedRow[]) => stateAt(head, listed, subjects));
  });
  const board = (list: Recheck) => renderHook(({ list, isMeasured = true }: { list: Recheck; isMeasured?: boolean }) => useRecheckBoard(list, reviews, isMeasured), { initialProps: { list } as { list: Recheck; isMeasured?: boolean } });
  const steadied = async (result: { current: ReturnType<typeof useRecheckBoard> }) => {
    await waitFor(() => expect(result.current.readingCauses).toBe(false));
    await waitFor(() => expect(result.current.steady).toBe(true));
  };
  const staleRows = (list: Recheck) => list.groups.find((group) => group.reason === 'stale')!.rows;
  const press = (result: { current: ReturnType<typeof useRecheckBoard> }, scope: string, rows: readonly ReturnType<typeof staleRows>[number][]) => act(() => result.current.settle(scope, rows, place));

  it('lists a settled part again for a new change, and for a review its document moved past', async () => {
    const list = partsAt({ a: ONE });
    const { result, rerender } = board(list);
    await steadied(result);
    press(result, 'row:a', staleRows(list));
    await waitFor(() => expect(result.current.triage.total).toBe(0));
    expect(result.current.settled).toBe(1);
    rerender({ list: partsAt({ a: TWO }) });
    expect(result.current.triage.total, 'a new change').toBe(1);
    expect(result.current.settled).toBe(0);
    rerender({ list: partsAt({ a: ONE }, [{ slug: 'capabilities/a', title: 'a', reason: 'changed-since-review' }]) });
    expect(result.current.triage.first.groups.map((group) => group.reason), 'a review').toEqual(['changed-since-review']);
  });

  it('marks the commit the row was listed at, not the one the repository stands at when it is pressed', async () => {
    const list = partsAt({ a: ONE });
    const { result } = board(list);
    await steadied(result);
    head = LATER;
    press(result, 'row:a', staleRows(list));
    await waitFor(() => expect(git.commit).toHaveBeenCalled());
    expect(git.commit.mock.calls[0][0].documents[0].after).toBe(`# note marked ${LISTED}`);
    expect(git.commit.mock.calls[0][0].expectedHead).toBe(LATER);
  });

  it('marks nothing when the code moved after the list was read, says so on the row and looks at Git again', async () => {
    const list = partsAt({ a: ONE });
    const { result } = board(list);
    await steadied(result);
    git.commit.mockImplementation(async (input) => committed([], { outcome: 'nothing', commit: null, codeMoved: pathsOf(input) }));
    git.look.mockClear();
    press(result, 'row:a', staleRows(list));
    await waitFor(() => expect(result.current.notices).toEqual({ 'row:capability:a': { kind: 'code-moved', name: 'a' } }));
    expect(result.current.triage.total).toBe(1);
    expect(git.look).toHaveBeenCalled();
  });

  it('marks nothing while Git does not say what the row stands on', async () => {
    const list = partsAt({ a: ONE });
    git.state.mockResolvedValue({ repository: true, head: LISTED, hold: null });
    const { result } = board(list);
    await steadied(result);
    press(result, 'row:a', staleRows(list));
    await waitFor(() => expect(result.current.notices['row:a']).toEqual({ kind: 'failed', detail: 'Git did not answer' }));
    expect(git.commit).not.toHaveBeenCalled();
  });

  it('calls a part a tidy-up only when every change since its document was checked is one', async () => {
    subjects = [{ subject: 'refactor: tidy', breaking: false, reverts: false }, { subject: 'feat: charge twice', breaking: false, reverts: false }];
    const { result } = board(partsAt({ a: ONE }));
    await steadied(result);
    expect(result.current.triage.tidy.count).toBe(0);
    expect(result.current.triage.first.groups).toMatchObject([{ title: 'charge twice', rows: [{ commit: ONE, behind: { path: 'src/older.rs' } }] }]);
    press(result, 'row:a', result.current.triage.first.groups[0].rows);
    await waitFor(() => expect(git.commit).toHaveBeenCalled());
    expect(git.commit.mock.calls[0][0].seen).toMatchObject([{ head: LISTED }]);
  });

  it('groups the rows once Git has said what is behind them, and calls none a tidy-up when it does not', async () => {
    subjects = [{ subject: 'refactor: tidy', breaking: false, reverts: false }];
    const { result } = board(partsAt({ a: ONE }));
    expect(result.current.ungrouped).toBe(true);
    await steadied(result);
    expect(result.current.triage.tidy.count).toBe(1);
    clearArrivalMemory();
    git.state.mockResolvedValue({ repository: true, head: LISTED, hold: null });
    const { result: silent } = board(partsAt({ a: ONE }));
    await steadied(silent);
    expect(silent.current.triage.tidy.count).toBe(0);
    expect(silent.current.triage.first.count).toBe(1);
  });

  it('lists a settled part again once a finished reading had left it out, and counts it as settled no more', async () => {
    const list = partsAt({ a: ONE });
    const { result, rerender } = board(list);
    await steadied(result);
    press(result, 'row:a', staleRows(list));
    await waitFor(() => expect(result.current.triage.total).toBe(0));
    rerender({ list: partsAt({}), isMeasured: false });
    rerender({ list });
    expect(result.current.triage.total, 'a folder still opening lists nothing').toBe(0);
    rerender({ list: partsAt({}) });
    expect(result.current.settled).toBe(1);
    branch.marks.clear();
    rerender({ list });
    expect(result.current.triage.total, 'another branch, without the mark').toBe(1);
    expect(result.current.settled).toBe(0);
    expect(Object.values(result.current.presses).map((kept) => kept.names)).toEqual([['a']]);
    await steadied(result);
    press(result, 'row:a', result.current.triage.first.groups[0].rows);
    await waitFor(() => expect(git.commit).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.triage.total).toBe(0));
  });

  it.each(['left', 'open'] as const)('lists a settled part again on a branch without its mark that was checked out before the list was read again, with the page %s', async (page) => {
    const list = partsAt({ a: ONE, b: ONE });
    const [a] = staleRows(list);
    const first = board(list);
    await steadied(first.result);
    press(first.result, 'row:a', [a]);
    await waitFor(() => expect(first.result.current.settled).toBe(1));
    if (page === 'left') first.unmount();
    branch.marks.clear();
    branch.look += 1;
    const answers = git.state.getMockImplementation()!;
    // Only the question how the rows stand goes unanswered; whether Git can commit is another.
    git.state.mockImplementation(async (root: string, listed?: readonly ListedRow[]) => {
      if (listed) throw new Error('busy');
      return answers(root);
    });
    const { result, rerender } = page === 'left' ? board(list) : first;
    rerender({ list });
    await waitFor(() => expect(git.state).toHaveBeenCalled());
    await act(() => Promise.resolve());
    expect(result.current.triage.total, 'Git has not answered').toBe(1);
    git.state.mockImplementation(answers);
    branch.look += 1;
    rerender({ list });
    await waitFor(() => expect(result.current.triage.total).toBe(2));
    expect(result.current.settled).toBe(0);
    await steadied(result);
    press(result, 'row:a', [a]);
    await waitFor(() => expect(git.commit).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.settled).toBe(1));
    expect(result.current.triage.total, 'its own branch lists it until it is read again').toBe(1);
  });

  it('lets go of an undone part once it is marked again, and keeps the others the same Undo brought back', async () => {
    const list = partsAt({ a: ONE, b: ONE });
    const { result, rerender } = board(list);
    await steadied(result);
    press(result, ONE, staleRows(list));
    await waitFor(() => expect(result.current.settled).toBe(2));
    rerender({ list: partsAt({}) });
    git.undo.mockResolvedValue({ outcome: 'undone', commit: LATER, undone: ['capabilities/a.md', 'capabilities/b.md'], skipped: [], detail: null });
    act(() => result.current.undo(Object.keys(result.current.presses)[0]));
    await waitFor(() => expect(result.current.triage.total).toBe(2));
    await steadied(result);
    press(result, 'row:a', staleRows(list).slice(0, 1));
    await waitFor(() => expect(git.commit).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.busy.size).toBe(0));
    rerender({ list: partsAt({ b: ONE }) });
    rerender({ list: partsAt({}) });
    expect(result.current.triage.first.groups.concat(result.current.triage.tidy.groups).flatMap((group) => group.rows.map((row) => row.name))).toEqual(['b']);
    expect(result.current.settled).toBe(1);
  });

  it('keeps a press, its Undo and its place in the queue when the folder is opened again', async () => {
    const list = partsAt({ a: ONE, b: ONE });
    const [a, b] = staleRows(list);
    const first = board(list);
    await steadied(first.result);
    let land = () => {};
    git.commit.mockImplementationOnce((input) => new Promise((resolve) => { land = () => resolve(committed(pathsOf(input))); }));
    press(first.result, 'row:a', [a]);
    await waitFor(() => expect(git.commit).toHaveBeenCalledTimes(1));
    first.unmount();
    own.session = 'vault#2';
    const again = board(list);
    await steadied(again.result);
    press(again.result, 'row:b', [b]);
    await act(() => Promise.resolve());
    expect(git.commit, 'the first is still committing').toHaveBeenCalledTimes(1);
    act(() => land());
    await waitFor(() => expect(Object.values(again.result.current.presses).map((kept) => kept.names)).toEqual([['a'], ['b']]));
  });

  it('marks nothing listed on another branch, says the repository moved and asks about the row again', async () => {
    const list = partsAt({ a: ONE });
    const { result } = board(list);
    await steadied(result);
    git.commit.mockImplementationOnce(async (input) => committed([], { outcome: 'nothing', commit: null, offBranch: pathsOf(input) }));
    git.look.mockClear();
    head = LATER;
    press(result, 'row:a', staleRows(list));
    await waitFor(() => expect(result.current.notices).toEqual({ 'row:a': { kind: 'head-moved' } }));
    expect(git.look).toHaveBeenCalled();
    await waitFor(() => expect(result.current.awaiting.size).toBe(0));
    await steadied(result);
    press(result, 'row:a', staleRows(list));
    await waitFor(() => expect(git.commit).toHaveBeenCalledTimes(2));
    expect(git.commit.mock.calls[1][0].documents[0].after).toBe(`# note marked ${LATER}`);
  });

  it('waits for Git to say what is behind a row, and a press that has to ask marks nothing', async () => {
    const list = partsAt({ a: ONE });
    subjects = [{ subject: 'feat!: charge twice', breaking: true, reverts: false }];
    let answer = () => {};
    git.state.mockImplementationOnce(() => new Promise((_, reject) => { answer = () => reject(new Error('busy')); }));
    const { result } = board(list);
    expect([...result.current.awaiting]).toEqual(['capability:a']);
    act(() => answer());
    await waitFor(() => expect(result.current.awaiting.size).toBe(0));
    await steadied(result);
    press(result, 'row:capability:a', staleRows(list));
    await waitFor(() => expect(result.current.notices).toEqual({ 'row:capability:a': { kind: 'read-now', name: 'a' } }));
    expect(git.commit).not.toHaveBeenCalled();
    expect(result.current.triage.first.groups).toMatchObject([{ title: 'charge twice' }]);
    await steadied(result);
    press(result, 'row:capability:a', result.current.triage.first.groups[0].rows);
    await waitFor(() => expect(result.current.settled).toBe(1));
    expect(result.current.notices).toEqual({});
  });

  it('keeps what someone saved while a press was committed, telling a document Undo cannot take back from one it can', async () => {
    const list = partsAt({ a: ONE, b: ONE });
    git.commit.mockImplementation(async (input) => committed(pathsOf(input), { rewritten: pathsOf(input), diskDiffers: ['capabilities/b.md'] }));
    const { result } = board(list);
    await steadied(result);
    press(result, ONE, staleRows(list));
    await waitFor(() => expect(Object.values(result.current.presses)).toMatchObject([{ rewritten: ['a'], diskDiffers: ['b'] }]));
  });

  it('forgets why a row was left once a later press on its group marks it', async () => {
    const list = partsAt({ a: ONE, b: ONE });
    const [a] = staleRows(list);
    const { result } = board(list);
    await steadied(result);
    git.commit.mockImplementationOnce(async (input) => committed([], { outcome: 'nothing', commit: null, codeMoved: pathsOf(input) }));
    press(result, 'row:capability:a', [a]);
    await waitFor(() => expect(result.current.notices).toEqual({ 'row:capability:a': { kind: 'code-moved', name: 'a' } }));
    await steadied(result);
    git.commit.mockImplementationOnce(async () => committed(['capabilities/a.md'], { codeMoved: ['capabilities/b.md'] }));
    press(result, ONE, staleRows(list));
    await waitFor(() => expect(result.current.notices).toEqual({ 'row:capability:b': { kind: 'code-moved', name: 'b' } }));
  });

  it('keeps the first press on a group, its count and its Undo, when the group is pressed again', async () => {
    const list = partsAt({ a: ONE, b: ONE });
    const [a, b] = staleRows(list);
    const { result } = board(list);
    await steadied(result);
    press(result, ONE, [a]);
    await waitFor(() => expect(result.current.triage.total).toBe(1));
    await steadied(result);
    press(result, ONE, [b]);
    await waitFor(() => expect(git.commit).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.busy.size).toBe(0));
    expect(Object.values(result.current.presses).map((kept) => kept.names)).toEqual([['a'], ['b']]);
    expect(result.current.triage.total).toBe(0);
    expect(result.current.settled).toBe(2);
    const [first] = Object.keys(result.current.presses);
    git.undo.mockResolvedValue({ outcome: 'undone', commit: LATER, undone: ['capabilities/a.md'], skipped: [], detail: null });
    act(() => result.current.undo(first));
    await waitFor(() => expect(Object.values(result.current.presses).map((kept) => kept.names)).toEqual([['b']]));
    expect(result.current.triage.total).toBe(1);
  });

  it('says on the pressed row what goes first, and then why nothing was asked of Git', async () => {
    const list = partsAt({ a: ONE });
    const { result, rerender } = board(list);
    await steadied(result);
    let refuse: (reason: string) => void = () => {};
    git.commit.mockImplementation(() => new Promise((_, reject) => { refuse = reject; }));
    press(result, 'row:a', staleRows(list));
    await waitFor(() => expect(git.commit).toHaveBeenCalled());
    turn.wait = { waiting: ['recheck'], behind: 'commit' };
    rerender({ list });
    expect(result.current.notices).toEqual({ 'row:a': { kind: 'waits', behind: 'commit' } });
    turn.wait = null;
    await act(async () => refuse('act-busy'));
    await waitFor(() => expect(result.current.notices).toEqual({ 'row:a': { kind: 'not-begun', code: 'act-busy' } }));
  });

  it('keeps a press, and says why, when Git can make no commit for its Undo', async () => {
    const list = partsAt({ a: ONE });
    const { result } = board(list);
    await steadied(result);
    press(result, 'row:a', staleRows(list));
    await waitFor(() => expect(result.current.settled).toBe(1));
    const [id] = Object.keys(result.current.presses);
    const hold = { reason: 'git', detail: 'no name or email for commits' };
    git.undo.mockResolvedValue({ outcome: 'held', commit: null, undone: [], skipped: [], detail: null, hold });
    act(() => result.current.undo(id));
    await waitFor(() => expect(result.current.notices).toEqual({ [id]: { kind: 'undo-held', ...hold } }));
    expect(Object.keys(result.current.presses)).toEqual([id]);
    expect(result.current.settled).toBe(1);
  });

  it('names only the parts still marked once an Undo took some of a press back', async () => {
    const list = partsAt({ a: ONE, b: ONE });
    git.commit.mockImplementation(async (input) => committed(pathsOf(input), { rewritten: pathsOf(input) }));
    const { result } = board(list);
    await steadied(result);
    press(result, ONE, staleRows(list));
    await waitFor(() => expect(result.current.settled).toBe(2));
    git.undo.mockResolvedValue({ outcome: 'undone', commit: LATER, undone: ['capabilities/a.md'], skipped: ['capabilities/b.md'], detail: null });
    act(() => result.current.undo(Object.keys(result.current.presses)[0]));
    await waitFor(() => expect(result.current.triage.total).toBe(1));
    expect(Object.values(result.current.presses)).toMatchObject([{ names: ['b'], rewritten: ['b'], rows: [{ key: 'capability:b' }] }]);
    expect(result.current.settled).toBe(1);
  });

  it('has a second press wait until the first has committed', async () => {
    const list = partsAt({ a: ONE, b: ONE });
    const [a, b] = staleRows(list);
    const { result } = board(list);
    await steadied(result);
    let running = false;
    git.commit.mockImplementation(async (input) => {
      if (running) return committed([], { outcome: 'refused', commit: null, detail: 'recheck-journal-unrecovered' });
      running = true;
      await Promise.resolve();
      running = false;
      return committed(pathsOf(input));
    });
    press(result, 'row:a', [a]);
    press(result, 'row:b', [b]);
    await waitFor(() => expect(result.current.busy.size).toBe(0));
    expect(result.current.notices).toEqual({});
    expect(Object.values(result.current.presses).flatMap((kept) => kept.names)).toEqual(['a', 'b']);
  });

  it('marks a part once when it is pressed by itself and then with its group', async () => {
    const list = partsAt({ a: ONE, b: ONE });
    const { result } = board(list);
    await steadied(result);
    press(result, 'row:a', staleRows(list).slice(0, 1));
    press(result, ONE, staleRows(list));
    await waitFor(() => expect(result.current.busy.size).toBe(0));
    expect(git.commit.mock.calls.map(([input]) => pathsOf(input))).toEqual([['capabilities/a.md'], ['capabilities/b.md']]);
  });

  it.each(['before', 'after'] as const)('shows a mark that committed %s the person came back', async (landed) => {
    const list = partsAt({ a: ONE });
    let land = () => undefined as void;
    git.commit.mockImplementation((input) => new Promise((resolve) => { land = () => resolve(committed(pathsOf(input))); }));
    const { result, unmount } = board(list);
    await steadied(result);
    press(result, 'row:a', staleRows(list));
    await waitFor(() => expect(git.commit).toHaveBeenCalled());
    unmount();
    if (landed === 'before') await act(async () => land());
    const back = board(list);
    if (landed === 'after') await act(async () => land());
    await waitFor(() => expect(Object.values(back.result.current.presses).map((kept) => kept.names)).toEqual([['a']]));
    expect(back.result.current.settled).toBe(1);
    expect(back.result.current.triage.total).toBe(0);
  });
});

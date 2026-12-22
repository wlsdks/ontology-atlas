import { act, renderHook, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { buildRecheck } from './recheck';
import { useRecheckBoard } from './use-recheck-board';

const git = vi.hoisted(() => ({ causes: vi.fn(), commit: vi.fn(), undo: vi.fn(), state: vi.fn() }));
const own = vi.hoisted(() => ({ marked: new Set<string>() }));

vi.mock('use-intl', () => ({ useLocale: () => 'en' }));
vi.mock('@/entities/vault-session', async () => ({
  ownWrite: (await import('@/entities/vault-session/model/local-vault/own-write')).ownWrite,
  useLocalVaultActions: () => ledger,
  useLocalVaultState: () => ({ handle: { rootPath: '/vault' }, manifest: { docs: [] } }),
  useVaultSessionIdentityScope: () => 'vault',
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({
  getTauriVaultRootPath: (handle: { rootPath: string }) => handle.rootPath,
}));
vi.mock('@/shared/lib/navigation/route-arrival-memory', () => ({
  useArrivalMemory: <T,>(_key: string | null, fallback: T) => useState(fallback),
}));
vi.mock('@/shared/lib/git/tauri-recheck', () => ({
  gitRecheckCauses: git.causes,
  gitRecheckCommit: git.commit,
  gitRecheckState: git.state,
  gitRecheckUndo: git.undo,
}));

const disk = vi.hoisted(() => ({ read: vi.fn(async (_root: string, _path: string) => '# note') }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => ({ readTauriVaultText: disk.read }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-edit', () => ({ markEvidenceChecked: async (text: string) => `${text} marked` }));

const ledger = { markSelfWrite: (slug: string) => void own.marked.add(slug), unmarkSelfWrite: (slug: string) => void own.marked.delete(slug) };
beforeEach(() => {
  own.marked.clear();
  git.causes.mockReset();
});

const SHA = 'a'.repeat(40);
const recheck = buildRecheck({
  locale: 'en',
  nodes: [{ id: 'capability:parser', title: 'Parser', kind: 'capability', projectIds: [], evidenceIds: ['capabilities/parser'] }] as never,
  reviewRows: [],
  stalePaths: new Map([['capability:parser', { path: 'src/parse.rs', gone: false, commit: SHA, changedAt: '2026-12-16T05:02:00Z' }]]),
});

const reviews = { busy: false, marks: {}, confirm: vi.fn(), release: vi.fn(), undo: vi.fn(), undoable: () => false };

describe('useRecheckBoard', () => {
  it('says the commits behind the rows could not be read, instead of rows that simply have none', async () => {
    git.causes.mockRejectedValue(new Error('git refused'));
    const { result } = renderHook(() => useRecheckBoard(recheck, reviews));
    await waitFor(() => expect(result.current.readingCauses).toBe(false));
    expect(result.current.causesUnread).toBe(true);
  });

  it('reads as known once Git answers', async () => {
    git.causes.mockResolvedValue([{ commit: SHA, subject: 'feat: parse', committedAt: '2026-12-16T05:02:00Z' }]);
    const { result } = renderHook(() => useRecheckBoard(recheck, reviews));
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
    const { result, rerender } = renderHook(({ list }) => useRecheckBoard(list, reviews), { initialProps: { list: listOf(SHA, B) } });
    expect(result.current.ungrouped).toBe(true);
    await waitFor(() => expect(groupsOf(result.current)).toEqual(['change a', 'change b']));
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

  it('counts a press only once the rows have stood still, so a double press never marks the next concept', async () => {
    git.causes.mockImplementation(named);
    const { result, rerender } = renderHook(({ list }) => useRecheckBoard(list, reviews), { initialProps: { list: listOf(SHA, B) } });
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
    git.state.mockResolvedValue({ repository: true, head: 'd'.repeat(40), hold: null });
    git.commit.mockResolvedValue({ outcome: 'committed', commit: C, changedMeanwhile: [], written: ['capabilities/a.md'], restored: [], detail: null, hold: null });
    git.undo.mockResolvedValue({ outcome: 'undone', commit: C, undone: ['capabilities/a.md'], skipped: [], detail: null });
    const { result, rerender } = renderHook(({ list }) => useRecheckBoard(list, reviews), { initialProps: { list: listOf(SHA) } });
    await waitFor(() => expect(groupsOf(result.current)).toEqual(['change a']));
    await waitFor(() => expect(result.current.steady).toBe(true));
    act(() => result.current.settle('g', listOf(SHA).groups[0].rows, { groupKey: SHA, tier: 'first', title: '', meta: '' }));
    await waitFor(() => expect(result.current.triage.total).toBe(0));
    rerender({ list: listOf() });
    act(() => result.current.undo('g'));
    await waitFor(() => expect(result.current.presses.g).toBeUndefined());
    expect(result.current.triage.first.groups.map((group) => group.rows.map((row) => row.name))).toEqual([['a']]);
    rerender({ list: listOf(SHA) });
    expect(result.current.triage.total).toBe(1);
  });

  it('marks what Still true and its Undo write as the app’s own, and nothing they left alone', async () => {
    git.causes.mockImplementation(named);
    git.state.mockResolvedValue({ repository: true, head: 'd'.repeat(40), hold: null });
    const list = listOf(SHA, B);
    const { result } = renderHook(() => useRecheckBoard(list, reviews));
    const rows = list.groups.flatMap((group) => group.rows);
    const during: string[][] = [];
    const answer = { commit: C, changedMeanwhile: ['capabilities/b.md'], written: ['capabilities/a.md'], restored: [], detail: null, hold: null };
    git.commit.mockImplementation(async () => {
      during.push([...own.marked]);
      return { ...answer, outcome: 'committed' };
    });
    const place = { groupKey: 'g', tier: 'first', title: '', meta: '' } as const;
    await waitFor(() => expect(result.current.steady).toBe(true));
    act(() => result.current.settle('g', rows, place));
    await waitFor(() => expect(result.current.presses.g).toBeDefined());
    expect(during).toEqual([['capabilities/a', 'capabilities/b']]);
    expect([...own.marked]).toEqual(['capabilities/a']);

    own.marked.clear();
    git.undo.mockResolvedValue({ outcome: 'undone', commit: C, undone: ['capabilities/a.md'], skipped: [], detail: null });
    act(() => result.current.undo('g'));
    await waitFor(() => expect(result.current.presses.g).toBeUndefined());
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
    git.state.mockResolvedValue({ repository: true, head: 'd'.repeat(40), hold: null });
    git.commit.mockResolvedValue({ outcome: 'committed', commit: C, changedMeanwhile: [], written: ['capabilities/a.md'], restored: [], detail: null, hold: null });
    disk.read.mockImplementation(async (_root, path) => {
      if (path === 'capabilities/b.md') throw new Error('unreadable');
      return '# note';
    });
    const list = listOf(SHA, B);
    const { result } = renderHook(() => useRecheckBoard(list, reviews));
    await waitFor(() => expect(result.current.steady).toBe(true));
    act(() => result.current.settle('g', list.groups.flatMap((group) => group.rows), { groupKey: 'g', tier: 'first', title: '', meta: '' }));
    await waitFor(() => expect(result.current.presses.g?.names).toEqual(['a']));
    expect(result.current.notices.g).toEqual({ kind: 'edited', keys: [], unread: ['b'] });
    disk.read.mockImplementation(async () => '# note');
  });
});

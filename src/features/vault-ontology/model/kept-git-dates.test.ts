// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { createFakeGitDates, pathsAskedToDate, type FakeGitDates } from '@/tests/helpers/fake-git-dates';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ since: vi.fn() }));
vi.mock('@/shared/lib/git/tauri-git', () => ({ gitDatesSince: mocks.since }));

import { askGitDates, resetKeptGitDates, useGitHistoryMoves } from './kept-git-dates';

const dated = (path: string, lastChangedAt: string) => ({ path, exists: true, isDir: false, lastChangedAt });

let git: FakeGitDates;
beforeEach(() => {
  resetKeptGitDates();
  git = createFakeGitDates();
  git.documents.set('pay.md', dated('pay.md', '2026-11-01T00:00:00Z'));
  git.code.set('pay.md', dated('pay.md', '2026-11-10T00:00:00Z'));
  mocks.since.mockReset();
  mocks.since.mockImplementation(git.since);
});
afterEach(() => void vi.useRealTimers());

describe('askGitDates', () => {
  it('answers asks of one moment with one read, and a cited path apart from a document of its name', async () => {
    const answers = await Promise.all([askGitDates('/vault', ['pay.md'], []), askGitDates('/vault', ['pay.md'], ['pay.md'])]);
    expect(git.asks).toHaveLength(1);
    expect(answers[0]).toBe(answers[1]);
    expect(answers[0]!.documents.get('pay.md')!.lastChangedAt).toBe('2026-11-01T00:00:00Z');
    expect(answers[0]!.code.get('pay.md')!.lastChangedAt).toBe('2026-11-10T00:00:00Z');
  });

  it('never answers one folder from what another holds', async () => {
    await askGitDates('/one', ['pay.md'], []);
    git.asks.length = 0;
    await askGitDates('/two', ['pay.md'], []);
    expect(git.asks).toMatchObject([{ root: '/two', history: null, vaultPaths: ['pay.md'] }]);
  });

  it('keeps nothing while a repository has no commit', async () => {
    git.history = null;
    await askGitDates('/vault', ['pay.md'], []);
    await askGitDates('/vault', ['pay.md'], []);
    expect(git.asks.map((ask) => ask.history)).toEqual([null, null]);
    expect(pathsAskedToDate(git)).toEqual(['pay.md', 'pay.md']);
  });
});

describe('useGitHistoryMoves', () => {
  it('notices a commit made while the window keeps the focus, and stops asking when no screen shows dates', async () => {
    vi.useFakeTimers();
    await askGitDates('/vault', ['pay.md'], []);
    const first = renderHook(() => useGitHistoryMoves('/vault'));
    const second = renderHook(() => useGitHistoryMoves('/vault'));
    git.asks.length = 0;
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(git.asks, 'two screens share one check').toHaveLength(1);
    expect(pathsAskedToDate(git)).toEqual([]);
    expect(first.result.current).toBe(0);

    git.history = 'h2';
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect([first.result.current, second.result.current]).toEqual([1, 1]);

    first.unmount();
    second.unmount();
    git.asks.length = 0;
    await vi.advanceTimersByTimeAsync(180_000);
    expect(git.asks).toEqual([]);
  });
});

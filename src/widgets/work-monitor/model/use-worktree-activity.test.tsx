import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';
import { lateAfter, lateRead, type ReadOf } from '@/tests/helpers/late-read';
import { READ_GAP_MS } from '@/shared/lib/work-status/read-when-changed';
import { READS_A_MINUTE, beatFor, nextToRead, useWorktreeActivity } from './use-worktree-activity';

const native = vi.hoisted(() => ({ readActivityStamps: vi.fn<ReadOf<'work_status_activity_stamps'>>(), readWorktreeActivity: vi.fn<ReadOf<'work_status_activity'>>() }));
vi.mock('@/shared/lib/work-status/tauri-work-status', async () => (await import('@/tests/helpers/late-read')).asReplies(native));

it('gives every running worktree its beat within six reads a minute', () => {
  for (const running of [1, 6, 12, 40]) expect(running * (60_000 / beatFor(running))).toBeLessThanOrEqual(READS_A_MINUTE);
});

describe('nextToRead', () => {
  const NOW = 100_000;
  const visits = new Map(['a', 'b', 'c', 'd'].map((key, index) => [key, { atMs: index * 1000, stamp: 's1', again: null }]));
  const due = (byKey: Record<string, 'changed' | 'beat'>) => (key: string) => byKey[key] ?? null;

  it('reads one never read first, even past the minute\u2019s reads', () => {
    const reads = Array.from({ length: READS_A_MINUTE }, () => NOW);
    expect(nextToRead(['a', 'new', 'newer'], visits, reads, due({ a: 'changed' }), NOW)).toBe('new');
  });

  it('puts one that changed before a beat, and the one read longest ago first', () => {
    expect(nextToRead(['a', 'd', 'c', 'b'], visits, [], due({ a: 'beat', d: 'changed', c: 'changed' }), NOW)).toBe('c');
    expect(nextToRead(['d', 'b'], visits, [], due({ b: 'beat', d: 'beat' }), NOW)).toBe('b');
    expect(nextToRead(['a', 'b'], visits, [], due({}), NOW)).toBeUndefined();
  });

  it('waits once the last minute held six reads', () => {
    const reads = Array.from({ length: READS_A_MINUTE }, (_, index) => NOW - 59_999 + index);
    expect(nextToRead(['a'], visits, reads, due({ a: 'changed' }), NOW)).toBeUndefined();
    expect(nextToRead(['a'], visits, reads, due({ a: 'changed' }), NOW + 1)).toBe('a');
  });
});

describe('useWorktreeActivity', () => {
  const KEYS = ['feat-a'];
  const NONE_RUNNING: ReadonlySet<string> = new Set();
  const READ: WorktreeActivity = { stamp: 's1', commits: [], onBase: false, uncommitted: 2, latestFile: 'a.ts', files: [], removedFiles: [], readAtMs: 0, behind: 0, unpushed: 0, committedFiles: [], committedCount: 0, inBase: false, whole: true };
  const settle = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const DEADLINE_MS = 15_000;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    native.readActivityStamps.mockReset().mockResolvedValue({ 'feat-a': 's1' });
    native.readWorktreeActivity.mockReset().mockResolvedValue(READ);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('holds a read Git did not answer as not read, never as still reading, and asks again on the beat', async () => {
    native.readWorktreeActivity.mockRejectedValueOnce(new Error('ipc closed'));
    const { result } = renderHook(() => useWorktreeActivity('/repo', 'main', KEYS, NONE_RUNNING));
    await settle(0);
    expect(result.current.get('feat-a')).toMatchObject({ commits: null, uncommitted: null, files: [] });

    await settle(beatFor(0) + 4_000);
    expect(native.readWorktreeActivity).toHaveBeenCalledTimes(2);
    expect(result.current.get('feat-a')).toBe(READ);
  });

  it('asks a quiet worktree again only when its stamp moves once it was read', async () => {
    const { result } = renderHook(() => useWorktreeActivity('/repo', 'main', KEYS, NONE_RUNNING));
    await settle(0);
    expect(result.current.get('feat-a')).toBe(READ);
    await settle(beatFor(0) * 4);
    expect(native.readWorktreeActivity).toHaveBeenCalledTimes(1);
  });

  it('reads twelve worktrees at once, then at most six a minute though all keep changing', async () => {
    const keys = Array.from({ length: 12 }, (_, index) => `tree-${index}`);
    let stamp = 0;
    native.readActivityStamps.mockImplementation(() => {
      stamp += 1;
      return Promise.resolve(Object.fromEntries(keys.map(key => [key, `s${stamp}`])));
    });
    renderHook(() => useWorktreeActivity('/repo', 'main', keys, NONE_RUNNING));
    await settle(0);
    expect(native.readWorktreeActivity).toHaveBeenCalledTimes(12);
    native.readWorktreeActivity.mockClear();

    await settle(10 * 60_000);
    expect(native.readWorktreeActivity.mock.calls.length).toBeLessThanOrEqual(10 * READS_A_MINUTE);
    expect(new Set(native.readWorktreeActivity.mock.calls.map(call => call[1])).size, 'none waits forever').toBe(12);
  });

  it('reads the worktree a person waits for at the next look, past the minute\u2019s reads, and once', async () => {
    const keys = Array.from({ length: 8 }, (_, index) => `tree-${index}`);
    native.readActivityStamps.mockResolvedValue(Object.fromEntries(keys.map(key => [key, 's1'])));
    const awaited = { current: new Set<string>() };
    renderHook(() => useWorktreeActivity('/repo', 'main', keys, NONE_RUNNING, undefined, awaited));
    await settle(0);
    native.readWorktreeActivity.mockClear();
    awaited.current.add('tree-5');
    await settle(4_000);
    expect(native.readWorktreeActivity.mock.calls.map(call => call[1])).toEqual(['tree-5']);
    await settle(20_000);
    expect(native.readWorktreeActivity).toHaveBeenCalledTimes(1);
  });

  const show = async (state: DocumentVisibilityState) => {
    vi.mocked(Object.getOwnPropertyDescriptor(document, 'visibilityState')!.get!).mockReturnValue(state);
    document.dispatchEvent(new Event('visibilitychange'));
    await settle(0);
  };

  it('reads a quiet worktree again after a pause nobody watched, counted from the last ask and not from the hide', async () => {
    const { result } = renderHook(() => useWorktreeActivity('/repo', 'main', KEYS, NONE_RUNNING));
    await settle(0);
    await show('hidden');
    await settle(8_000);
    await show('visible');
    expect(native.readWorktreeActivity).toHaveBeenCalledTimes(1);

    // Asks come 2 and 6 s after the return; the hide starts 3.5 s after the last of them.
    await settle(9_500);
    await show('hidden');
    await settle(6_000);
    expect(result.current.get('feat-a'), 'the page keeps what it shows').toBe(READ);
    await show('visible');
    expect(native.readWorktreeActivity).toHaveBeenCalledTimes(2);
  });

  it('keeps what it read through a read longer than Rust holds the lists after an ask', async () => {
    native.readActivityStamps.mockResolvedValue({ a: 's1', b: 's1' });
    native.readWorktreeActivity.mockImplementation(async (_root: string, key: string) => {
      if (key === 'b') await new Promise(resolve => setTimeout(resolve, 12_000));
      return READ;
    });
    renderHook(() => useWorktreeActivity('/repo', 'main', ['a', 'b'], NONE_RUNNING));
    await settle(60_000);
    expect(native.readWorktreeActivity).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['for the files', () => native.readWorktreeActivity.mockResolvedValueOnce({ ...READ, uncommitted: null, whole: false })],
    ['before the deadline', () => native.readWorktreeActivity.mockImplementationOnce(lateAfter(DEADLINE_MS))],
    ['for the commits', () => native.readWorktreeActivity.mockResolvedValueOnce({ ...READ, commits: null, whole: false })],
  ])('asks again in a minute, not on every beat, when Git ran out of time %s', async (_when, answerLate) => {
    answerLate();
    const { result } = renderHook(() => useWorktreeActivity('/repo', 'main', KEYS, NONE_RUNNING));
    await settle(55_000);
    expect(native.readWorktreeActivity).toHaveBeenCalledTimes(1);
    await settle(25_000);
    expect(native.readWorktreeActivity).toHaveBeenCalledTimes(2);
    expect(result.current.get('feat-a')).toBe(READ);
  });

  it.each([[1, 10], [3, 12]])('reads %i worktrees, the last one always late, at most %i times in ten minutes', async (count, most) => {
    const keys = Array.from({ length: count }, (_, index) => `feat-${index}`);
    native.readActivityStamps.mockResolvedValue(Object.fromEntries(keys.map(key => [key, 's1'])));
    native.readWorktreeActivity.mockImplementation((_root: string, key: string) => (key === keys.at(-1) ? lateAfter(DEADLINE_MS)() : Promise.resolve(READ)));
    renderHook(() => useWorktreeActivity('/repo', 'main', keys, NONE_RUNNING));
    await settle(10 * 60_000);
    expect(native.readWorktreeActivity.mock.calls.length).toBeLessThanOrEqual(most);
    expect(native.readWorktreeActivity.mock.calls.length).toBeGreaterThan(count + 5);
  });

  it('says the commits were not read, beside the files it held, once two reads in a row ask for a short pause', async () => {
    native.readWorktreeActivity.mockResolvedValueOnce(READ).mockImplementation(() => Promise.reject(lateRead(250)));
    const { result } = renderHook(() => useWorktreeActivity('/repo', 'main', KEYS, NONE_RUNNING));
    await settle(0);
    native.readActivityStamps.mockResolvedValue({ 'feat-a': 's2' });
    const settleUntilRead = async (times: number) => {
      for (let seconds = 0; seconds < 120 && native.readWorktreeActivity.mock.calls.length < times; seconds += 1) await settle(1_000);
      expect(native.readWorktreeActivity).toHaveBeenCalledTimes(times);
    };
    await settleUntilRead(2);
    expect(result.current.get('feat-a')?.commits, 'one late read keeps what it showed').toBe(READ.commits);
    await settleUntilRead(3);
    expect(result.current.get('feat-a')).toMatchObject({ commits: null, whole: false, uncommitted: READ.uncommitted, readAtMs: READ.readAtMs });
  });

  it('asks once about worktrees whose branch Git can never compare with the base', async () => {
    const keys = ['pages-0', 'pages-1', 'pages-2'];
    native.readActivityStamps.mockResolvedValue(Object.fromEntries(keys.map(key => [key, 's1'])));
    native.readWorktreeActivity.mockResolvedValue({ ...READ, committedCount: null });
    renderHook(() => useWorktreeActivity('/repo', 'main', keys, NONE_RUNNING));
    await settle(10 * 60_000);
    expect(native.readWorktreeActivity).toHaveBeenCalledTimes(3);
  });

  it('shows new commits beside the files it held when Git was late for the files alone', async () => {
    const { result } = renderHook(() => useWorktreeActivity('/repo', 'main', KEYS, NONE_RUNNING));
    await settle(0);
    native.readWorktreeActivity.mockResolvedValue({ ...READ, stamp: 's2', uncommitted: null, latestFile: null, readAtMs: 9, unpushed: 3, whole: false });
    native.readActivityStamps.mockResolvedValue({ 'feat-a': 's2' });
    await settle(20_000);
    expect(result.current.get('feat-a')).toEqual({ ...READ, stamp: 's2', unpushed: 3, whole: false });
  });

  it('drops the count a push would send once the stamp moved, though Rust answers nothing while another read hangs', async () => {
    native.readWorktreeActivity.mockResolvedValue({ ...READ, unpushed: 2 });
    const { result } = renderHook(() => useWorktreeActivity('/r', 'main', KEYS, new Set(KEYS)));
    await settle(0);
    expect(result.current.get('feat-a')?.unpushed).toBe(2);
    native.readActivityStamps.mockResolvedValue({ 'feat-a': 's2' });
    native.readWorktreeActivity.mockResolvedValue(null);
    await settle(10 * 60_000);
    expect(result.current.get('feat-a')).toMatchObject({ unpushed: null, uncommitted: 2 });
  });

  it.each([{ why: 'was late for', whole: false, held: 0 }, { why: 'refused', whole: true, held: 2 }])('says files were not read when Git $why them and $held were held before', async ({ whole, held }) => {
    native.readWorktreeActivity.mockResolvedValue({ ...READ, uncommitted: held });
    const { result } = renderHook(() => useWorktreeActivity('/r', 'main', KEYS, new Set(KEYS)));
    await settle(0);
    native.readActivityStamps.mockResolvedValue({ 'feat-a': 's2' });
    native.readWorktreeActivity.mockResolvedValue({ ...READ, stamp: 's2', uncommitted: null, unpushed: 3, whole });
    await settle(READ_GAP_MS * 2);
    expect(result.current.get('feat-a')).toMatchObject({ uncommitted: null, unpushed: 3 });
  });

  it('keeps the commits and files it showed when a later read is late, without the count a push would send', async () => {
    const { result } = renderHook(() => useWorktreeActivity('/repo', 'main', KEYS, NONE_RUNNING));
    await settle(0);
    native.readWorktreeActivity.mockImplementation(lateAfter(DEADLINE_MS));
    native.readActivityStamps.mockResolvedValue({ 'feat-a': 's2' });
    await settle(60_000);
    expect(native.readWorktreeActivity).toHaveBeenCalledTimes(2);
    expect(result.current.get('feat-a')).toEqual({ ...READ, unpushed: null });
  });

  describe('beside a waiting agent', () => {
    const AGENT = new Set(KEYS);
    const pulse = (told: { watchedSinceMs: number | null; lastChangeAtMs?: number }) => new Map([['feat-a', { lastChangeAtMs: null, ...told }]]);
    const watch = (told: Parameters<typeof pulse>[0], root = '/repo') =>
      renderHook(({ pulses }) => useWorktreeActivity(root, 'main', KEYS, AGENT, pulses), { initialProps: { pulses: pulse(told) } });
    const reads = () => native.readWorktreeActivity.mock.calls.length;

    it('reads a watched worktree ten times in ten idle minutes, and sixty where nobody watches', async () => {
      watch({ watchedSinceMs: 0 });
      await settle(10 * 60_000);
      expect(reads()).toBeGreaterThanOrEqual(9);
      expect(reads()).toBeLessThanOrEqual(11);
      native.readWorktreeActivity.mockClear();
      watch({ watchedSinceMs: null });
      const both = reads();
      await settle(10 * 60_000);
      expect(reads() - both).toBeGreaterThan(50);
    });

    it('sees a push made in a terminal at the next stamp', async () => {
      native.readWorktreeActivity.mockResolvedValue({ ...READ, unpushed: 3 });
      const { result } = watch({ watchedSinceMs: 0 });
      await settle(20_000);
      expect(reads()).toBe(1);
      native.readWorktreeActivity.mockResolvedValue({ ...READ, stamp: 's2', unpushed: 0 });
      native.readActivityStamps.mockResolvedValue({ 'feat-a': 's2' });
      await settle(5_000);
      expect(reads()).toBe(2);
      expect(result.current.get('feat-a')).toMatchObject({ stamp: 's2', unpushed: 0 });
      expect(native.readActivityStamps).toHaveBeenLastCalledWith('/repo', 'main');
    });

    it('returns to ten seconds when the watcher reports an error', async () => {
      const { rerender } = watch({ watchedSinceMs: 0 });
      await settle(50_000);
      expect(reads()).toBe(1);
      rerender({ pulses: pulse({ watchedSinceMs: null }) });
      const before = reads();
      await settle(60_000);
      expect(reads() - before).toBeGreaterThanOrEqual(5);
    });

    it('returns to ten seconds once a read finds a file the watcher never told of', async () => {
      watch({ watchedSinceMs: 0 }, '/lost');
      await settle(30_000);
      native.readWorktreeActivity.mockResolvedValue({ ...READ, files: [{ path: 'lost.ts', changedAt: 1, isNew: true }] });
      await settle(60_000);
      const before = reads();
      await settle(60_000);
      expect(reads() - before).toBeGreaterThanOrEqual(5);
    });

    it('goes on believing the watcher after a file changed while the screen was hidden', async () => {
      const { rerender } = watch({ watchedSinceMs: 0 });
      await settle(30_000);
      const show = async (state: DocumentVisibilityState) => {
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
        document.dispatchEvent(new Event('visibilitychange'));
        await settle(0);
      };
      await show('hidden');
      await settle(60_000);
      native.readWorktreeActivity.mockResolvedValue({ ...READ, files: [{ path: 'meanwhile.ts', changedAt: 1, isNew: true }] });
      await show('visible');
      rerender({ pulses: pulse({ watchedSinceMs: Date.now() }) });
      await settle(30_000);
      const before = reads();
      await settle(5 * 60_000);
      expect(reads() - before).toBeLessThanOrEqual(6);
    });

    it('hides the count a push would send while a stamp cannot be read, and shows it again after', async () => {
      native.readWorktreeActivity.mockResolvedValue({ ...READ, unpushed: 3 });
      const { result } = watch({ watchedSinceMs: 0 });
      await settle(3_500);
      native.readActivityStamps.mockRejectedValueOnce(new Error('ipc closed'));
      await settle(4_000);
      expect(result.current.get('feat-a')?.unpushed).toBeNull();
      await settle(4_000);
      expect(result.current.get('feat-a')?.unpushed).toBe(3);
      expect(reads()).toBe(1);
    });

    it('shows the count of a read at once though a commit fell between the look and the read', async () => {
      native.readWorktreeActivity.mockResolvedValue({ ...READ, stamp: 's2', unpushed: 3 });
      const { result } = watch({ watchedSinceMs: 0 });
      await settle(0);
      expect(result.current.get('feat-a')?.unpushed).toBe(3);
    });

    it('reads on after the clock was set back, however many reads the minute held', async () => {
      watch({ watchedSinceMs: null });
      await settle(60_000);
      vi.setSystemTime(Date.now() - 24 * 60 * 60_000);
      const before = reads();
      await settle(60_000);
      expect(reads() - before).toBeGreaterThanOrEqual(4);
    });

    it('asks again after a failure at the pace it had, though the worktree is watched', async () => {
      native.readWorktreeActivity.mockRejectedValue(new Error('ipc closed'));
      watch({ watchedSinceMs: 0 });
      await settle(60_000);
      expect(reads()).toBeGreaterThanOrEqual(5);
    });
  });
});

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { lateAfter, type ReadOf } from '@/tests/helpers/late-read';
import { boardAnswer, processAnswer, worktreeAnswer } from '@/tests/helpers/work-status-answers';
import { WATCH_INTERVAL_MS, useWorkStatus } from './use-work-status';

const bridge = vi.hoisted(() => ({
  readWorkStatus: vi.fn<ReadOf<'work_status_read'>>(),
  readWorkStatusFingerprint: vi.fn<ReadOf<'work_status_fingerprint'>>(),
}));
vi.mock('@/shared/lib/work-status/tauri-work-status', async () => (await import('@/tests/helpers/late-read')).asReplies(bridge));

let visibility: DocumentVisibilityState = 'visible';

function setVisibility(next: DocumentVisibilityState) {
  visibility = next;
  document.dispatchEvent(new Event('visibilitychange'));
}

/** Lets the hook's awaited bridge calls settle without advancing the watch interval. */
async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

describe('useWorkStatus', () => {
  it('asks again after a read that failed at the pace of a refused one, not at every look', async () => {
    bridge.readWorkStatus.mockRejectedValue(new Error('atlas-defect'));
    const { result } = renderHook(() => useWorkStatus('/repo'));
    await flush();
    expect(result.current.failure).toBe('failed');
    await act(() => vi.advanceTimersByTimeAsync(4900));
    expect(bridge.readWorkStatus).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(4100));
    expect(bridge.readWorkStatus).toHaveBeenCalledTimes(2);
  });

  beforeEach(() => {
    vi.useFakeTimers();
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    bridge.readWorkStatus.mockResolvedValue(boardAnswer());
    bridge.readWorkStatusFingerprint.mockResolvedValue('same');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    bridge.readWorkStatus.mockReset();
    bridge.readWorkStatusFingerprint.mockReset();
  });

  it('stops asking Git while the screen is hidden and reads once when it returns', async () => {
    renderHook(() => useWorkStatus('/repo'));
    await flush();
    expect(bridge.readWorkStatus).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(WATCH_INTERVAL_MS * 2);
    });
    const visibleDigests = bridge.readWorkStatusFingerprint.mock.calls.length;
    expect(visibleDigests).toBeGreaterThan(1);

    act(() => setVisibility('hidden'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(WATCH_INTERVAL_MS * 10);
    });
    expect(bridge.readWorkStatusFingerprint).toHaveBeenCalledTimes(visibleDigests);
    expect(bridge.readWorkStatus).toHaveBeenCalledTimes(1);

    act(() => setVisibility('visible'));
    await flush();
    expect(bridge.readWorkStatus).toHaveBeenCalledTimes(2);
  });

  it('reads once more when the screen returned during a read, which may have looked before', async () => {
    let answer = () => {};
    bridge.readWorkStatus.mockImplementationOnce(() => new Promise((resolve) => {
      answer = () => resolve(boardAnswer());
    }));
    renderHook(() => useWorkStatus('/repo'));
    await flush();
    act(() => setVisibility('hidden'));
    act(() => setVisibility('visible'));
    answer();
    await flush();
    expect(bridge.readWorkStatus).toHaveBeenCalledTimes(1);

    await act(() => vi.advanceTimersByTimeAsync(WATCH_INTERVAL_MS * 4));
    expect(bridge.readWorkStatus).toHaveBeenCalledTimes(2);
  });

  it('asks nothing after unmount', async () => {
    const { unmount } = renderHook(() => useWorkStatus('/repo'));
    await flush();
    unmount();
    const digests = bridge.readWorkStatusFingerprint.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(WATCH_INTERVAL_MS * 10);
    });
    act(() => setVisibility('visible'));
    expect(bridge.readWorkStatusFingerprint).toHaveBeenCalledTimes(digests);
    expect(bridge.readWorkStatus).toHaveBeenCalledTimes(1);
  });

  it('rereads when the digest changes', async () => {
    renderHook(() => useWorkStatus('/repo'));
    await flush();
    bridge.readWorkStatusFingerprint.mockResolvedValue('moved');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(WATCH_INTERVAL_MS);
    });
    expect(bridge.readWorkStatus).toHaveBeenCalledTimes(2);
  });

  const DEADLINE_MS = 30_000;
  const settle = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it('keeps the board on screen through late reads, says so, and asks again a minute after each ended', async () => {
    const { result } = renderHook(() => useWorkStatus('/repo'));
    await flush();
    const shown = result.current;
    bridge.readWorkStatusFingerprint.mockImplementation(async () => `moved-${Date.now()}`);
    bridge.readWorkStatus.mockImplementation(lateAfter(DEADLINE_MS));
    await settle(10 * 60_000);
    expect(result.current).toEqual({ ...shown, failure: 'late' });
    expect(bridge.readWorkStatus.mock.calls.length).toBeLessThanOrEqual(8);
    expect(bridge.readWorkStatus.mock.calls.length).toBeGreaterThanOrEqual(6);
  });

  it('says a first read was late, no other failure, and shows the board once one ends in time', async () => {
    bridge.readWorkStatus.mockImplementationOnce(lateAfter(DEADLINE_MS));
    const { result } = renderHook(() => useWorkStatus('/repo'));
    await settle(DEADLINE_MS);
    expect(result.current).toMatchObject({ snapshot: null, failure: 'late' });
    await settle(65_000);
    expect(result.current).toMatchObject({ snapshot: { root: '/repo' }, failure: null });
  });

  it('reads a folder that answers again at once, not at the end of the pause', async () => {
    bridge.readWorkStatusFingerprint.mockImplementation(lateAfter(5000));
    bridge.readWorkStatus.mockImplementationOnce(lateAfter(DEADLINE_MS));
    const { result } = renderHook(() => useWorkStatus('/repo'));
    await settle(DEADLINE_MS + 5000);
    expect(result.current.failure).toBe('late');
    bridge.readWorkStatusFingerprint.mockResolvedValue('back');
    await settle(10_000);
    expect(result.current).toMatchObject({ snapshot: { root: '/repo' }, failure: null });
  });

  it('shows that it reads when asked again after a late read, and keeps a board and the words of an ungranted folder', async () => {
    bridge.readWorkStatus.mockImplementation(lateAfter(DEADLINE_MS));
    const { result, rerender } = renderHook(({ attempt }) => useWorkStatus('/repo', attempt), { initialProps: { attempt: 0 } });
    await settle(DEADLINE_MS);
    expect(result.current.failure).toBe('late');
    rerender({ attempt: 1 });
    expect(result.current).toMatchObject({ snapshot: null, failure: null });
    for (const [attempt, status] of (['ready', 'ungranted'] as const).entries()) {
      bridge.readWorkStatus.mockResolvedValue(boardAnswer({ status }));
      rerender({ attempt: 2 * attempt + 2 });
      await settle(1000);
      rerender({ attempt: 2 * attempt + 3 });
      expect(result.current.snapshot).toMatchObject({ status });
      await settle(1000);
    }
  });

  it('asks for the rest of a board with a late part within a minute, and no more once it is whole', async () => {
    bridge.readWorkStatus.mockResolvedValueOnce(boardAnswer({ whole: false }));
    renderHook(() => useWorkStatus('/repo'));
    await settle(65_000);
    expect(bridge.readWorkStatus).toHaveBeenCalledTimes(2);
    await settle(5 * 60_000);
    expect(bridge.readWorkStatus).toHaveBeenCalledTimes(2);
  });

  it('reads the board every minute while its digest cannot be taken, which hides every change', async () => {
    bridge.readWorkStatusFingerprint.mockImplementation(lateAfter(5000));
    renderHook(() => useWorkStatus('/repo'));
    await settle(10 * 60_000);
    expect(bridge.readWorkStatus.mock.calls.length).toBeGreaterThanOrEqual(8);
    expect(bridge.readWorkStatus.mock.calls.length).toBeLessThanOrEqual(11);
  });

  const refused = boardAnswer({ agentProcessesRead: { kind: 'unknown', why: 'refused' } });

  it('keeps the board with its agents while the system refuses its processes, says its age, and reads at once when it tells them', async () => {
    bridge.readWorkStatus.mockResolvedValue(boardAnswer({ worktrees: [worktreeAnswer('a'), worktreeAnswer('b', { agentProcesses: [processAnswer(41)] })] }));
    const { result } = renderHook(() => useWorkStatus('/repo'));
    await flush();
    const shown = result.current;
    bridge.readWorkStatusFingerprint.mockResolvedValue(null);
    bridge.readWorkStatus.mockResolvedValue(refused);
    await settle(30_000);
    expect(result.current).toEqual({ ...shown, failure: 'late' });
    expect(bridge.readWorkStatus).toHaveBeenCalledTimes(2);
    bridge.readWorkStatusFingerprint.mockResolvedValue('same');
    bridge.readWorkStatus.mockResolvedValue(shown.snapshot!);
    await settle(4000);
    expect(result.current).toMatchObject({ snapshot: shown.snapshot, failure: null });
  });

  it('keeps the board with its agents and says that nothing reads them any more once their reader stopped', async () => {
    bridge.readWorkStatus.mockResolvedValue(boardAnswer({ worktrees: [worktreeAnswer('b', { agentProcesses: [processAnswer(41)] })] }));
    const { result } = renderHook(() => useWorkStatus('/repo'));
    await flush();
    const shown = result.current;
    bridge.readWorkStatusFingerprint.mockResolvedValue(null);
    bridge.readWorkStatus.mockResolvedValue({ ...refused, agentProcessesRead: { kind: 'unknown', why: 'stopped' } });
    await settle(30_000);
    expect(result.current).toEqual({ ...shown, failure: 'stopped' });
  });

  it('does not keep a board on which nobody worked, which would go on saying so', async () => {
    bridge.readWorkStatus.mockResolvedValue(boardAnswer({ worktrees: [worktreeAnswer('a')] }));
    const { result } = renderHook(() => useWorkStatus('/repo'));
    await flush();
    bridge.readWorkStatusFingerprint.mockResolvedValue(null);
    bridge.readWorkStatus.mockResolvedValue(refused);
    await settle(30_000);
    expect(result.current).toMatchObject({ snapshot: refused, failure: null });
  });

  it('shows a first read whose processes were refused, and asks again within ten seconds though its digest stands', async () => {
    bridge.readWorkStatus.mockResolvedValueOnce(refused);
    const { result } = renderHook(() => useWorkStatus('/repo'));
    await flush();
    expect(result.current).toMatchObject({ snapshot: refused, failure: null });
    await settle(10_000);
    expect(result.current.snapshot?.agentProcessesRead).toEqual({ kind: 'known' });
    expect(bridge.readWorkStatus).toHaveBeenCalledTimes(2);
  });
});

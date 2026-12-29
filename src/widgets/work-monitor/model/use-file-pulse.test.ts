import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lateAfter, type ReadOf } from '@/tests/helpers/late-read';
import { PULSE_ASK_MS, useFilePulse } from './use-file-pulse';

const native = vi.hoisted(() => ({ readFilePulse: vi.fn<ReadOf<'work_status_file_pulse'>>(), pauseFilePulse: vi.fn(), setFilePulseRead: vi.fn() }));
vi.mock('@/shared/lib/work-status/tauri-work-status', async () => (await import('@/tests/helpers/late-read')).asReplies(native));

const settle = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const IDS = ['feat-a', 'feat-b'];
const quiet = { worktrees: { 'feat-a': { watchedSinceMs: 0, lastChangeAtMs: null, steps: [] }, 'feat-b': { watchedSinceMs: 0, lastChangeAtMs: null, steps: [] } } };
const changedA = (atMs: number) => ({
  worktrees: { ...quiet.worktrees, 'feat-a': { watchedSinceMs: 0, lastChangeAtMs: atMs, steps: [{ atMs: atMs - (atMs % 10_000), count: 1 }] } },
});

let visibility: DocumentVisibilityState = 'visible';
function setVisibility(next: DocumentVisibilityState) {
  visibility = next;
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('useFilePulse', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    native.readFilePulse.mockReset().mockResolvedValue(quiet);
    native.pauseFilePulse.mockReset().mockResolvedValue(undefined);
    native.setFilePulseRead.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('asks every two seconds for the worktrees listed, and holds the counts each answer carries', async () => {
    const { result } = renderHook(() => useFilePulse('/repo', IDS, true));
    await settle(0);
    expect(result.current.status).toBe('read');
    expect(native.readFilePulse.mock.calls[0]).toEqual(['/repo', IDS]);

    const changedAtMs = Date.now();
    native.readFilePulse.mockResolvedValue(changedA(changedAtMs));
    await settle(PULSE_ASK_MS);
    expect(result.current.worktrees.get('feat-a')?.lastChangeAtMs).toBe(changedAtMs);
    await settle(PULSE_ASK_MS * 3);
    expect(native.readFilePulse).toHaveBeenCalledTimes(5);
  });

  it('keeps its object when an answer changes nothing, so nothing downstream redraws', async () => {
    const { result } = renderHook(() => useFilePulse('/repo', IDS, true));
    await settle(0);
    const first = result.current;
    await settle(PULSE_ASK_MS * 2);
    expect(result.current).toBe(first);
  });

  it('ends the watcher while hidden, asks nothing, and keeps the counts it had for when it shows', async () => {
    native.readFilePulse.mockResolvedValue(changedA(Date.now()));
    const { result } = renderHook(() => useFilePulse('/repo', IDS, true));
    await settle(0);
    setVisibility('hidden');
    const asked = native.readFilePulse.mock.calls.length;
    await settle(PULSE_ASK_MS * 30);
    expect(native.readFilePulse).toHaveBeenCalledTimes(asked);
    expect(native.pauseFilePulse).toHaveBeenCalledTimes(1);
    expect(native.setFilePulseRead.mock.calls).toEqual([[true]]);
    expect(result.current.worktrees.get('feat-a')?.lastChangeAtMs).not.toBeNull();

    setVisibility('visible');
    await settle(0);
    expect(native.readFilePulse).toHaveBeenCalledTimes(asked + 1);
  });

  it('starts no watcher on a screen hidden from the start', async () => {
    visibility = 'hidden';
    renderHook(() => useFilePulse('/repo', IDS, true));
    await settle(PULSE_ASK_MS * 30);
    expect(native.readFilePulse).not.toHaveBeenCalled();
  });

  it('switched off, tells Rust to drop every count, asks nothing and holds no count', async () => {
    const { result, rerender } = renderHook(({ on }) => useFilePulse('/repo', IDS, on), { initialProps: { on: true } });
    await settle(0);
    rerender({ on: false });
    const asked = native.readFilePulse.mock.calls.length;
    await settle(PULSE_ASK_MS * 30);
    expect(native.readFilePulse).toHaveBeenCalledTimes(asked);
    expect(native.setFilePulseRead.mock.calls).toEqual([[true], [false]]);
    expect(result.current).toMatchObject({ status: 'off', worktrees: new Map() });
  });

  it('drops an answer that lands after the pulse was switched off', async () => {
    let answer: (value: ReturnType<typeof changedA>) => void = () => undefined;
    native.readFilePulse.mockReturnValue(new Promise(resolve => (answer = resolve)));
    const { result, rerender } = renderHook(({ on }) => useFilePulse('/repo', IDS, on), { initialProps: { on: true } });
    await settle(0);
    rerender({ on: false });
    answer(changedA(Date.now()));
    await settle(0);
    rerender({ on: true });
    expect(result.current.worktrees.size).toBe(0);
  });

  it('says nothing and stops asking where this system has no pulse', async () => {
    native.readFilePulse.mockResolvedValue(null);
    const { result } = renderHook(() => useFilePulse('/repo', IDS, true));
    await settle(PULSE_ASK_MS * 10);
    expect(result.current.status).toBe('unsupported');
    expect(native.readFilePulse).toHaveBeenCalledTimes(1);
  });

  it('says a read that failed failed, drops the counts it held, and asks again in two seconds', async () => {
    native.readFilePulse.mockResolvedValue(changedA(Date.now()));
    const { result } = renderHook(() => useFilePulse('/repo', IDS, true));
    await settle(0);
    expect(result.current.status).toBe('read');

    native.readFilePulse.mockRejectedValue(new Error('ipc closed'));
    await settle(PULSE_ASK_MS);
    expect(result.current.status).toBe('failed');
    expect(result.current.worktrees.size).toBe(0);

    native.readFilePulse.mockResolvedValue(quiet);
    await settle(PULSE_ASK_MS);
    expect(result.current.status).toBe('read');
  });

  it('says the changes were not read while the switch cannot be sent, and sends it again with each ask', async () => {
    native.setFilePulseRead.mockRejectedValueOnce(new Error('ipc closed'));
    native.readFilePulse.mockImplementation(async () => (native.setFilePulseRead.mock.calls.length > 1 ? quiet : null));
    const { result } = renderHook(() => useFilePulse('/repo', IDS, true));
    await settle(0);
    expect(result.current.status).toBe('failed');
    await settle(PULSE_ASK_MS);
    expect(result.current.status).toBe('read');
    await settle(PULSE_ASK_MS);
    expect(native.setFilePulseRead).toHaveBeenCalledTimes(2);
  });

  it('sends Rust only the repository and worktree ids, never a file name', async () => {
    renderHook(() => useFilePulse('/repo', IDS, true));
    await settle(PULSE_ASK_MS * 2);
    for (const call of native.readFilePulse.mock.calls) expect(call).toEqual(['/repo', IDS]);
  });

  it('keeps the counts through a late answer and asks again two seconds after it', async () => {
    const { result } = renderHook(() => useFilePulse('/repo', IDS, true));
    await settle(0);
    const held = result.current;
    expect(held.status).toBe('read');
    native.readFilePulse.mockImplementationOnce(lateAfter(15_000));
    await settle(PULSE_ASK_MS + 15_000);
    expect(result.current).toBe(held);
    expect(native.readFilePulse).toHaveBeenCalledTimes(2);
    await settle(PULSE_ASK_MS);
    expect(native.readFilePulse).toHaveBeenCalledTimes(3);
  });
});

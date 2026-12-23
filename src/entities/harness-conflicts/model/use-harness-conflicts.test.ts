// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { HarnessConflictsRead } from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';

const bridge = { reads: [] as { again: boolean; land: (answer: HarnessConflictsRead) => void; refuse: () => void }[], fingerprint: 'v1', stats: 0, statRefused: false };

vi.mock('@/shared/lib/harness-conflicts/tauri-harness-conflicts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/harness-conflicts/tauri-harness-conflicts')>()),
  readHarnessConflicts: (_root: string, again = false) =>
    new Promise<HarnessConflictsRead>((land, refuse) => bridge.reads.push({ again, land, refuse: () => refuse(new Error('refused')) })),
}));
vi.mock('@/shared/lib/work-status/tauri-work-status', async () => (await import('@/tests/helpers/late-read')).asReplies({
  isWorkStatusAvailable: () => true,
  readWorkStatusFingerprint: () => {
    bridge.stats += 1;
    return bridge.statRefused ? Promise.reject(new Error('stat refused')) : Promise.resolve(bridge.fingerprint);
  },
}));

const { useHarnessConflicts } = await import('./use-harness-conflicts');

const read = (branches: number): HarnessConflictsRead => ({ state: 'read', readAtMs: 0, base: 'main', branches, compared: [], pairs: [], clean: [], untried: [] });
let repository = '';
let count = 0;
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const answerRead = (index: number, answer: HarnessConflictsRead) => act(async () => bridge.reads[index]?.land(answer));
const show = (visible: boolean) =>
  act(async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(visible ? 'visible' : 'hidden');
    document.dispatchEvent(new Event('visibilitychange'));
  });

beforeEach(() => {
  vi.useFakeTimers();
  repository = `/repo/${(count += 1)}`;
  bridge.reads = [];
  bridge.fingerprint = 'v1';
  bridge.stats = 0;
  bridge.statRefused = false;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('useHarnessConflicts', () => {
  it('reads once on show, then only after a fingerprint change, and not twice in ten seconds', async () => {
    const hook = renderHook(() => useHarnessConflicts(repository));
    expect(bridge.reads).toHaveLength(1);
    expect(hook.result.current.drawn).toBe(false);
    await answerRead(0, read(2));
    expect(hook.result.current.drawn).toBe(true);
    await pass(60_000);
    expect(bridge.reads).toHaveLength(1);
    bridge.fingerprint = 'v2';
    await pass(4_000);
    expect(bridge.reads).toHaveLength(2);
    await answerRead(1, read(2));
    bridge.fingerprint = 'v3';
    await pass(5_000);
    expect(bridge.reads).toHaveLength(2);
    await pass(5_000);
    expect(bridge.reads).toHaveLength(3);
  });

  it('compares in full when Git refuses the stat, so a failure is shown instead of a stale count', async () => {
    renderHook(() => useHarnessConflicts(repository));
    await answerRead(0, read(2));
    await pass(4_000);
    bridge.statRefused = true;
    await pass(10_000);
    expect(bridge.reads).toHaveLength(2);
  });

  it('starts nothing while the window is hidden', async () => {
    await show(false);
    renderHook(() => useHarnessConflicts(repository));
    bridge.fingerprint = 'v2';
    await pass(60_000);
    expect(bridge.reads).toHaveLength(0);
    expect(bridge.stats).toBe(0);
    await show(true);
    expect(bridge.reads).toHaveLength(1);
  });

  it('runs no watch of its own beside a screen that has one, and reads when that one saw a change', async () => {
    const hook = renderHook(({ watched }) => useHarnessConflicts(repository, watched), { initialProps: { watched: 1 } });
    await answerRead(0, read(2));
    await pass(30_000);
    expect(bridge.stats).toBe(0);
    expect(bridge.reads).toHaveLength(1);
    hook.rerender({ watched: 2 });
    expect(bridge.reads).toHaveLength(2);
  });

  it('drops a read that ends after a newer one', async () => {
    const hook = renderHook(() => useHarnessConflicts(repository));
    await pass(10_000);
    act(() => hook.result.current.compareAgain());
    expect(bridge.reads.map(({ again }) => again)).toEqual([false, true]);
    await answerRead(1, read(5));
    await answerRead(0, read(2));
    expect(hook.result.current.last?.branches).toBe(5);
    expect(hook.result.current.again).toBe(false);
  });

  it('keeps a press made while a read runs until a read of its own ends', async () => {
    const hook = renderHook(() => useHarnessConflicts(repository));
    await pass(2_000);
    act(() => hook.result.current.compareAgain());
    await answerRead(0, read(2));
    expect(hook.result.current.again).toBe(true);
    await pass(8_000);
    expect(bridge.reads.at(-1)?.again).toBe(true);
    await answerRead(1, read(3));
    expect(hook.result.current.again).toBe(false);
  });

  it('keeps the last comparison under a failure, and shares it with the next screen', async () => {
    const first = renderHook(() => useHarnessConflicts(repository));
    await answerRead(0, read(4));
    first.unmount();
    const second = renderHook(() => useHarnessConflicts(repository));
    expect(second.result.current.last?.branches).toBe(4);
    expect(bridge.reads).toHaveLength(1);
    await pass(10_000);
    await act(async () => bridge.reads[1]?.refuse());
    expect(second.result.current.answer?.state).toBe('failed');
    expect(second.result.current.last?.branches).toBe(4);
    expect(second.result.current.drawn).toBe(true);
  });

  it('draws no tab for one worktree or for a first read that was refused', async () => {
    const hook = renderHook(() => useHarnessConflicts(repository));
    await act(async () => bridge.reads[0]?.refuse());
    expect(hook.result.current.drawn).toBe(false);
    await pass(10_000);
    act(() => hook.result.current.compareAgain());
    await answerRead(1, { state: 'oneWorktree' });
    expect(hook.result.current.drawn).toBe(false);
    expect(hook.result.current.refused).toBe(false);
  });
});

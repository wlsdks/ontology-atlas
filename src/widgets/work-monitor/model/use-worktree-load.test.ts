import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FULL_SAMPLES } from '@/shared/lib/work-status/signals/load';
import { HIDDEN_KEEP_MS } from '@/shared/lib/work-status/use-agent-sessions';
import { lateAfter, type ReadOf } from '@/tests/helpers/late-read';
import type { LoadRead, MacLoad } from '@/shared/contract/work-status';
import { LOAD_SAMPLE_MS, LOAD_SHARED_MS, RATE_ASK_MS, useWorktreeLoad } from './use-worktree-load';

const native = vi.hoisted(() => ({ readLoad: vi.fn<ReadOf<'work_status_load'>>(), setLoadRead: vi.fn() }));
vi.mock('@/shared/lib/work-status/tauri-work-status', async () => (await import('@/tests/helpers/late-read')).asReplies(native));

const settle = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const mac: MacLoad = { memoryUsedBytes: 1, memoryTotalBytes: 2, pressure: 'normal', cpuCores: 10, coreCount: 10, gpuPercent: null, loadAverage1: null };
const SAMPLE: LoadRead = { status: 'read', sessions: {}, mac, ports: null, outsidePrograms: null, weights: [] };
const FAILED: LoadRead = { status: 'failed', sessions: {}, mac: null, ports: null, outsidePrograms: null, weights: [] };

let visibility: DocumentVisibilityState = 'visible';
function setVisibility(next: DocumentVisibilityState) {
  visibility = next;
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('useWorktreeLoad', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    native.readLoad.mockReset().mockResolvedValue(SAMPLE);
    native.setLoadRead.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('samples once every five seconds while visible, after telling Rust it is on', async () => {
    const { result } = renderHook(() => useWorktreeLoad('/repo', true));
    await settle(0);
    expect(result.current).toMatchObject({ status: 'read', sample: SAMPLE });
    await settle(LOAD_SAMPLE_MS * 4);
    expect(native.readLoad).toHaveBeenCalledTimes(5);
    expect(native.setLoadRead.mock.calls).toEqual([[true]]);
  });

  it('sends the session pids and step starts of the moment with each ask, and a new set starts no sample of its own', async () => {
    const { rerender } = renderHook(({ pids, starts }) => useWorktreeLoad('/repo', true, pids, starts), {
      initialProps: { pids: [20], starts: undefined as Record<number, number> | undefined },
    });
    await settle(0);
    expect(native.readLoad.mock.calls).toEqual([['/repo', [20], undefined]]);
    rerender({ pids: [20, 30], starts: { 20: 1_000 } });
    await settle(0);
    expect(native.readLoad).toHaveBeenCalledTimes(1);
    expect(native.setLoadRead.mock.calls).toEqual([[true]]);
    await settle(LOAD_SAMPLE_MS);
    expect(native.readLoad.mock.calls[1]).toEqual(['/repo', [20, 30], { 20: 1_000 }]);
  });

  it('asks once more a second after a sample without CPU figures, and at once when the sessions become known meanwhile', async () => {
    const unrated: LoadRead = { ...SAMPLE, mac: { ...mac, cpuCores: null } };
    native.readLoad.mockResolvedValue(unrated);
    const { rerender } = renderHook(({ pids }) => useWorktreeLoad('/rated', true, pids), { initialProps: { pids: [] as number[] } });
    await settle(0);
    rerender({ pids: [20] });
    await settle(0);
    expect(native.readLoad.mock.calls.map(([, pids]) => pids), 'without a pause').toEqual([[], [20]]);
    await settle(RATE_ASK_MS);
    expect(native.readLoad).toHaveBeenCalledTimes(3);
    await settle(LOAD_SAMPLE_MS - 1);
    expect(native.readLoad, 'the soon ask comes once').toHaveBeenCalledTimes(3);
  });

  it('tells Running of every answered sample, with the pids it asked for', async () => {
    const heard: unknown[] = [];
    renderHook(() => useWorktreeLoad('/repo', true, [20], undefined, event => heard.push(event)));
    await settle(0);
    expect(heard).toEqual([expect.objectContaining({ pids: [20], read: expect.objectContaining({ status: 'read' }) })]);
  });

  it('keeps the history of a repository through a visit elsewhere, closed meanwhile, and not of another one', async () => {
    const first = renderHook(({ root }) => useWorktreeLoad(root, true), { initialProps: { root: '/kept' } });
    await settle(LOAD_SAMPLE_MS);
    first.unmount();
    await settle(LOAD_SAMPLE_MS * 4);

    const { result, rerender } = renderHook(({ root }) => useWorktreeLoad(root, true), { initialProps: { root: '/kept' } });
    const kinds = () => result.current.history.moments.map(moment => ('missing' in moment ? moment.missing : 'read'));
    expect(result.current.status).toBe('pending');
    expect(kinds()).toEqual(['read', 'read', 'closed']);
    await settle(0);
    expect(kinds()).toEqual(['read', 'read', 'closed', 'read']);

    rerender({ root: '/other' });
    expect(kinds()).toEqual([]);
    rerender({ root: '/kept' });
    expect(kinds()).toEqual([]);
  });

  it('asks about another repository without telling Rust to let go of its last sample, and tells it once when closed', async () => {
    const { rerender, unmount } = renderHook(({ root }) => useWorktreeLoad(root, true), { initialProps: { root: '/one' } });
    await settle(LOAD_SAMPLE_MS);
    rerender({ root: '/two' });
    await settle(0);
    expect(native.readLoad.mock.calls.map(([root]) => root)).toEqual(['/one', '/one', '/two']);
    const offs = () => native.setLoadRead.mock.calls.filter(([on]) => on === false).length;
    expect(offs()).toBe(0);
    unmount();
    await settle(0);
    expect(offs()).toBe(1);
  });

  it('says of a sample only that it began at most as long before its ask as Rust shares one, through a failed one too', async () => {
    const askedAtMs = Date.now();
    native.readLoad.mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve(SAMPLE), 1_000)));
    const { result } = renderHook(() => useWorktreeLoad('/repo', true));
    await settle(1_000);
    expect(result.current).toMatchObject({ sample: SAMPLE, begunAfterMs: askedAtMs - LOAD_SHARED_MS });
    native.readLoad.mockResolvedValue(FAILED);
    await settle(LOAD_SAMPLE_MS);
    expect(result.current).toMatchObject({ status: 'failed', begunAfterMs: askedAtMs - LOAD_SHARED_MS });
  });

  it('switched off, empties the history', async () => {
    const { result, rerender } = renderHook(({ on }) => useWorktreeLoad('/emptied', on), { initialProps: { on: true } });
    await settle(0);
    expect(result.current.history.moments).toHaveLength(1);
    rerender({ on: false });
    rerender({ on: true });
    expect(result.current.history).toMatchObject({ startedAtMs: null, moments: [] });
  });

  it('drops the ports and outside names ten seconds after the page hides, and keeps the figures and the history', async () => {
    const names: Pick<LoadRead, 'ports' | 'outsidePrograms'> = {
      ports: [{ ports: [3000], holder: { kind: 'outside' }, isServer: false, isAirplay: false, tool: 'node', name: 'Sample', app: null, script: null, folder: [], worktreeId: null, startedAt: null, memoryBytes: null, stopPid: null }],
      outsidePrograms: { programs: [{ name: 'Sample', app: null, plain: null, count: 1, cpuCores: null, memoryBytes: 1 }], rest: null, agents: [] },
    };
    native.readLoad.mockResolvedValue({ ...SAMPLE, ...names });
    const { result } = renderHook(() => useWorktreeLoad('/hidden', true));
    await settle(0);
    setVisibility('hidden');
    await settle(HIDDEN_KEEP_MS - 1);
    expect(result.current.sample).toMatchObject(names);
    await settle(1);
    expect(result.current.sample).toMatchObject({ ports: null, outsidePrograms: null, weights: [] });
    expect(result.current.sample!.mac).toBe(mac);
    expect(result.current.history.moments).toHaveLength(2);
  });

  it('tells Rust to stop when the page hides before the next repository is known', async () => {
    const { rerender } = renderHook(({ root }: { root: string | null }) => useWorktreeLoad(root, true), { initialProps: { root: '/a' as string | null } });
    await settle(0);
    rerender({ root: null });
    native.setLoadRead.mockClear();
    setVisibility('hidden');
    await settle(0);
    expect(native.setLoadRead.mock.calls).toEqual([[false]]);
  });

  it('never runs two samples together, however long one takes', async () => {
    let answer: (value: LoadRead) => void = () => undefined;
    native.readLoad.mockReturnValue(new Promise(resolve => (answer = resolve)));
    renderHook(() => useWorktreeLoad('/repo', true));
    await settle(LOAD_SAMPLE_MS * 10);
    setVisibility('hidden');
    setVisibility('visible');
    await settle(LOAD_SAMPLE_MS * 10);
    expect(native.readLoad).toHaveBeenCalledTimes(1);
    answer(SAMPLE);
    await settle(0);
  });

  it('samples nothing while hidden and tells Rust to drop its sample; shown, it tells Rust again first', async () => {
    renderHook(() => useWorktreeLoad('/repo', true));
    await settle(0);
    setVisibility('hidden');
    await settle(LOAD_SAMPLE_MS * 30);
    expect(native.readLoad).toHaveBeenCalledTimes(1);
    expect(native.setLoadRead.mock.calls).toEqual([[true], [false]]);

    setVisibility('visible');
    await settle(0);
    expect(native.setLoadRead.mock.calls).toEqual([[true], [false], [true]]);
    expect(native.readLoad).toHaveBeenCalledTimes(2);
  });

  it('shows a failed sample as failed, with no number and no header warning', async () => {
    native.readLoad.mockResolvedValue({ ...SAMPLE, mac: { ...mac, gpuPercent: 99 } });
    const { result } = renderHook(() => useWorktreeLoad('/repo', true));
    await settle(LOAD_SAMPLE_MS * (FULL_SAMPLES - 1));
    expect(result.current.pressure.gpu.warning).toBe(true);
    native.readLoad.mockResolvedValue(FAILED);
    await settle(LOAD_SAMPLE_MS);
    expect(result.current).toMatchObject({ status: 'failed', sample: null });
    expect(result.current.pressure.gpu.warning).toBe(false);
    native.readLoad.mockRejectedValue(new Error('read failed'));
    await settle(LOAD_SAMPLE_MS);
    expect(result.current.status).toBe('failed');
  });

  it('judges the computer from each sample: reading before the first, then its verdict held through one calm sample, not read after a failure', async () => {
    native.readLoad.mockResolvedValueOnce({ ...SAMPLE, mac: { ...mac, pressure: 'critical' } }).mockResolvedValueOnce(SAMPLE).mockResolvedValue(FAILED);
    const { result } = renderHook(() => useWorktreeLoad('/repo', true));
    expect(result.current.judgement.verdict).toBe('first');
    await settle(0);
    expect(result.current.judgement).toMatchObject({ verdict: 'over', cause: 'pressureCritical' });
    const judged = result.current.judgement;
    await settle(LOAD_SAMPLE_MS - 1);
    expect(result.current.judgement).toBe(judged);
    await settle(1);
    // A verdict steps down only after six samples under its line.
    expect(result.current.judgement).not.toBe(judged);
    expect(result.current.judgement.verdict).toBe('over');
    await settle(LOAD_SAMPLE_MS);
    expect(result.current.judgement.verdict).toBe('unread');
  });

  it('switched off, samples nothing, tells Rust, and holds no sample', async () => {
    const { result, rerender } = renderHook(({ on }) => useWorktreeLoad('/repo', on), { initialProps: { on: true } });
    await settle(0);
    rerender({ on: false });
    await settle(LOAD_SAMPLE_MS * 30);
    expect(native.readLoad).toHaveBeenCalledTimes(1);
    expect(native.setLoadRead).toHaveBeenLastCalledWith(false);
    expect(result.current).toMatchObject({ status: 'off', sample: null });
  });

  it('a no-source answer is unsupported at once', async () => {
    native.readLoad.mockResolvedValue({ kind: 'unknown', why: 'no-source' });
    const { result } = renderHook(() => useWorktreeLoad('/repo', true));
    await settle(0);
    expect(result.current).toMatchObject({ status: 'unsupported', sample: null });
    await settle(LOAD_SAMPLE_MS * 10);
    expect(native.readLoad).toHaveBeenCalledTimes(1);
  });

  it('a null answer is Rust holding load off, so it asks again and tells Rust on each time', async () => {
    native.readLoad.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    const { result } = renderHook(() => useWorktreeLoad('/repo', true));
    await settle(LOAD_SAMPLE_MS * 3);
    expect(result.current.status).toBe('pending');
    expect(native.readLoad).toHaveBeenCalledTimes(4);
    expect(native.setLoadRead.mock.calls.filter(([on]) => on === true)).toHaveLength(4);
    native.readLoad.mockResolvedValue(SAMPLE);
    await settle(LOAD_SAMPLE_MS);
    expect(result.current.status).toBe('read');
  });

  it('counts a switch that failed to turn on as a failed sample, and tells Rust on again with the next', async () => {
    native.setLoadRead.mockRejectedValueOnce(new Error('ipc closed'));
    const { result } = renderHook(() => useWorktreeLoad('/repo', true));
    await settle(0);
    expect(result.current).toMatchObject({ status: 'failed', sample: null });
    expect(native.readLoad).not.toHaveBeenCalled();
    await settle(LOAD_SAMPLE_MS);
    expect(result.current.status).toBe('read');
    expect(native.setLoadRead.mock.calls.filter(([on]) => on === true)).toHaveLength(2);
  });

  it('keeps the sample through a late one, and says a first one that is late was not read', async () => {
    native.readLoad.mockImplementationOnce(lateAfter(10_000));
    const { result } = renderHook(() => useWorktreeLoad('/repo', true));
    await settle(10_000);
    expect(result.current).toMatchObject({ status: 'failed', sample: null });
    await settle(LOAD_SAMPLE_MS);
    expect(result.current.sample).toBe(SAMPLE);
    native.readLoad.mockImplementationOnce(lateAfter(10_000));
    await settle(LOAD_SAMPLE_MS + 10_000);
    expect(result.current).toMatchObject({ status: 'read', sample: SAMPLE });
    expect(native.readLoad).toHaveBeenCalledTimes(3);
  });
});

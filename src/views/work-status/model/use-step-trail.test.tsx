import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { StepTrailRead } from '@/shared/lib/work-status/tauri-work-status';
import { lateAfter, type ReadOf } from '@/tests/helpers/late-read';
import { FIRST_TRAIL_ASK_MS, TRAIL_ASK_MS, useStepTrail } from './use-step-trail';
import { HIDDEN_KEEP_MS } from '@/shared/lib/work-status/use-agent-sessions';

const native = vi.hoisted(() => ({ readStepTrail: vi.fn<ReadOf<'work_status_step_trail'>>(), isWorkStatusAvailable: vi.fn() }));
vi.mock('@/shared/lib/work-status/tauri-work-status', async () => (await import('@/tests/helpers/late-read')).asReplies(native));

const settle = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const trail = (serial: number, pid = 41): StepTrailRead => ({
  serial, whole: true, gone: [],
  hands: [{ pid, subagent: null, knownSinceMs: 0, firstSeq: 0, steps: [{
    seq: 0, tool: 'Bash', line: { words: ['ls'], description: null, scriptLines: null, kind: null },
    startedAtMs: Date.now(), endedAtMs: null, failed: false, files: [],
  }] }],
});

let visibility: DocumentVisibilityState = 'visible';
const setVisibility = (next: DocumentVisibilityState) => act(() => {
  visibility = next;
  document.dispatchEvent(new Event('visibilitychange'));
});
const open = () => renderHook(({ root, on }) => useStepTrail(root, on), { initialProps: { root: '/repo', on: true } });

describe('useStepTrail', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    native.isWorkStatusAvailable.mockReset().mockReturnValue(true);
    native.readStepTrail.mockReset().mockImplementation(async () => trail(7));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('asks again soon until Rust has read, then every five seconds with the serial held', async () => {
    native.readStepTrail.mockResolvedValueOnce(null);
    const { result } = open();
    await settle(0);
    expect(result.current).toMatchObject({ status: 'pending', hands: new Map() });
    await settle(FIRST_TRAIL_ASK_MS);
    expect(result.current.status).toBe('read');
    const held = result.current;
    native.readStepTrail.mockResolvedValue({ serial: 7, whole: false, hands: [], gone: [] });
    await settle(TRAIL_ASK_MS);
    expect(native.readStepTrail.mock.calls).toEqual([['/repo', null], ['/repo', null], ['/repo', 7]]);
    expect(result.current).toBe(held);
  });

  it('holds nothing from the moment the steps are switched off, and takes no answer still on its way', async () => {
    const { result, rerender } = open();
    await settle(0);
    expect(result.current.hands.size).toBe(1);
    let land: (value: StepTrailRead) => void = () => undefined;
    native.readStepTrail.mockReturnValueOnce(new Promise(resolve => (land = resolve)));
    await settle(TRAIL_ASK_MS);
    rerender({ root: '/repo', on: false });
    expect(result.current).toEqual({ status: 'off', hands: new Map() });
    native.readStepTrail.mockResolvedValue(null);
    await act(async () => land(trail(8)));
    rerender({ root: '/repo', on: true });
    await settle(0);
    expect(result.current).toEqual({ status: 'pending', hands: new Map() });
    expect(native.readStepTrail.mock.lastCall).toEqual(['/repo', null]);
  });

  it('draws nothing of the repository before, not even once', async () => {
    const drawn: string[] = [];
    const { result, rerender } = renderHook(({ root }) => {
      const read = useStepTrail(root, true);
      drawn.push(`${root} ${read.hands.size}`);
      return read;
    }, { initialProps: { root: '/repo' } });
    await settle(0);
    expect(drawn).toContain('/repo 1');
    native.readStepTrail.mockResolvedValue(null);
    rerender({ root: '/other' });
    expect(result.current.hands.size).toBe(0);
    expect(drawn).not.toContain('/other 1');
    await settle(0);
    expect(native.readStepTrail.mock.lastCall).toEqual(['/other', null]);
  });

  it('holds nothing once Rust answers that it holds none, and then asks for the whole again', async () => {
    const { result } = open();
    await settle(0);
    expect(result.current.hands.size).toBe(1);
    native.readStepTrail.mockResolvedValue(null);
    await settle(TRAIL_ASK_MS);
    expect(result.current).toEqual({ status: 'pending', hands: new Map() });
    await settle(FIRST_TRAIL_ASK_MS);
    expect(native.readStepTrail.mock.lastCall).toEqual(['/repo', null]);
  });

  it('asks nothing while hidden, keeps the steps for ten seconds and then holds none', async () => {
    const { result } = open();
    await settle(0);
    setVisibility('hidden');
    await settle(HIDDEN_KEEP_MS - 1);
    expect(result.current.hands.size).toBe(1);
    await settle(1);
    expect(result.current).toEqual({ status: 'pending', hands: new Map() });
    expect(native.readStepTrail).toHaveBeenCalledTimes(1);
    setVisibility('visible');
    await settle(0);
    expect(native.readStepTrail.mock.lastCall).toEqual(['/repo', null]);
    expect(result.current.hands.size).toBe(1);
  });

  it('goes on from the serial held when it was hidden for less', async () => {
    const { result } = open();
    await settle(0);
    setVisibility('hidden');
    await settle(HIDDEN_KEEP_MS / 2);
    setVisibility('visible');
    await settle(0);
    expect(native.readStepTrail.mock.lastCall).toEqual(['/repo', 7]);
    await settle(HIDDEN_KEEP_MS);
    expect(result.current.hands.size).toBe(1);
  });

  it('forgets on its return when the hidden page ran no timer', async () => {
    const { result } = open();
    await settle(0);
    setVisibility('hidden');
    vi.setSystemTime(Date.now() + HIDDEN_KEEP_MS);
    native.readStepTrail.mockResolvedValue(null);
    setVisibility('visible');
    expect(result.current.hands.size).toBe(0);
  });

  it('asks nothing outside the app', async () => {
    native.isWorkStatusAvailable.mockReturnValue(false);
    const { result } = open();
    await settle(TRAIL_ASK_MS);
    expect(result.current.status).toBe('unsupported');
    expect(native.readStepTrail).not.toHaveBeenCalled();
  });

  it('keeps the steps through a late answer and goes on from the serial held', async () => {
    const { result } = open();
    await settle(0);
    const held = result.current;
    native.readStepTrail.mockImplementationOnce(lateAfter(5000));
    await settle(TRAIL_ASK_MS + 5000);
    expect(result.current).toBe(held);
    await settle(TRAIL_ASK_MS);
    expect(native.readStepTrail).toHaveBeenLastCalledWith('/repo', 7);
  });
});

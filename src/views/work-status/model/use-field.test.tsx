import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FieldLight, FieldLightsRead, FieldRead } from '@/shared/lib/work-status/tauri-work-status-field';

import { lateRead, type ReadOf } from '@/tests/helpers/late-read';

import { NO_LIGHTS, useField, withLights } from './use-field';

const native = vi.hoisted(() => ({ readField: vi.fn<ReadOf<'work_status_field'>>(), readFieldLights: vi.fn<ReadOf<'work_status_field_lights'>>() }));
vi.mock('@/shared/lib/work-status/tauri-work-status-field', async () => (await import('@/tests/helpers/late-read')).asReplies(native));

const light = (path: string, dot = 1): FieldLight => ({ dot, path, hands: [], uncommitted: [], isNew: false, isFolder: false });
const lights = (patch: Partial<FieldLightsRead> = {}): FieldLightsRead => ({ generation: 1, serial: 1, whole: true, lights: [light('a.ts')], gone: [], more: 0, leftOut: [], ...patch });
const field = (generation: number, patch: Partial<FieldRead> = {}): FieldRead => ({ status: 'read', generation, files: 2, filesPerDot: 1, folders: [], leaves: [], positions: '', leftOut: [], ...patch });
const ASK = { root: '/repo', worktreeIds: ['main'], width: 900, height: 700 };
const settle = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

let visibility: DocumentVisibilityState = 'visible';
const setVisibility = (next: DocumentVisibilityState) => act(() => {
  visibility = next;
  document.dispatchEvent(new Event('visibilitychange'));
});

describe('withLights', () => {
  it('works in what changed and what went out, and starts over on a whole answer', () => {
    const first = withLights(NO_LIGHTS, lights({ lights: [light('a.ts'), light('b.ts')] }));
    const next = withLights(first, lights({ serial: 2, whole: false, lights: [light('b.ts', 7), light('c.ts')], gone: ['a.ts'] }));
    expect([...next.byPath.values()].map(({ path, dot }) => `${path}:${dot}`)).toEqual(['b.ts:7', 'c.ts:1']);
    expect([...withLights(next, lights({ serial: 3, lights: [light('d.ts')] })).byPath.keys()]).toEqual(['d.ts']);
  });

  it('takes a new count of what was left out when no light changed', () => {
    const held = withLights(NO_LIGHTS, lights());
    expect(withLights(held, lights({ whole: false, lights: [] }))).toBe(held);
    expect(withLights(held, lights({ whole: false, lights: [], more: 3, leftOut: ['w1'] }))).toMatchObject({ more: 3, leftOut: ['w1'] });
  });
});

describe('useField', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    native.readField.mockReset().mockResolvedValue(field(1));
    native.readFieldLights.mockReset().mockResolvedValue(lights());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('lays the field out once and asks for the lights every five seconds from the serial it holds', async () => {
    const { result } = renderHook(() => useField(ASK));
    await settle(0);
    expect(result.current.field?.generation).toBe(1);
    expect([...result.current.lights.byPath.keys()]).toEqual(['a.ts']);
    await settle(10_000);
    expect(native.readField).toHaveBeenCalledTimes(1);
    expect(native.readFieldLights.mock.calls).toEqual([['/repo', 1, null], ['/repo', 1, 1], ['/repo', 1, 1]]);
  });

  it('keeps its object when an answer changes nothing, so nothing is drawn again', async () => {
    const { result } = renderHook(() => useField(ASK));
    await settle(0);
    const held = result.current;
    native.readFieldLights.mockResolvedValue(lights({ whole: false, lights: [] }));
    await settle(10_000);
    expect(result.current).toBe(held);
  });

  it('keeps what it holds when an answer is not there yet', async () => {
    const { result } = renderHook(() => useField(ASK));
    await settle(0);
    const held = result.current;
    native.readFieldLights.mockResolvedValue(null);
    await settle(5_000);
    expect(result.current).toBe(held);
  });

  it('drops the lights of another generation, whose dots are other files, and asks for the field anew', async () => {
    const { result } = renderHook(() => useField(ASK));
    await settle(0);
    native.readField.mockResolvedValue(field(2));
    native.readFieldLights.mockImplementation((_root: string, generation: number) => Promise.resolve(generation === 2 ? lights({ generation: 2, lights: [light('new.ts', 5)] }) : lights({ generation: 2, lights: [] })));
    await settle(5_000);
    expect(result.current.field?.generation).toBe(2);
    expect([...result.current.lights.byPath.keys()]).toEqual(['new.ts']);
    expect(native.readFieldLights.mock.calls.at(-1)).toEqual(['/repo', 2, null]);
  });

  it('asks again for a field Git could not list once the lights name a newer one', async () => {
    native.readField.mockResolvedValueOnce(field(0, { status: 'failed' }));
    native.readFieldLights.mockResolvedValueOnce(lights({ generation: 0, lights: [] }));
    const { result } = renderHook(() => useField(ASK));
    await settle(0);
    expect(result.current.field?.status).toBe('failed');
    await settle(5_000);
    expect(result.current.field?.status).toBe('read');
  });

  it('asks again for the field after a read that failed', async () => {
    native.readField.mockRejectedValueOnce('atlas-defect');
    const { result } = renderHook(() => useField(ASK));
    await settle(0);
    expect(result.current.field).toBeNull();
    await settle(5_000);
    expect(result.current.field?.status).toBe('read');
    expect(native.readField).toHaveBeenCalledTimes(2);
  });

  it('leaves a worktree Git lists too slowly for the lights to the field, which has more time', async () => {
    const { result } = renderHook(() => useField(ASK));
    await settle(0);
    const held = result.current;
    native.readFieldLights.mockRejectedValueOnce(lateRead());
    await settle(5_000);
    expect(result.current).toBe(held);
    expect(native.readField).toHaveBeenCalledTimes(1);
    await settle(5_000);
    expect(native.readField).toHaveBeenCalledTimes(2);
  });

  it('lays a pane being resized out once, when it is still', async () => {
    const { rerender } = renderHook(({ width }) => useField({ ...ASK, width }), { initialProps: { width: 900 } });
    await settle(0);
    for (const width of [890, 880, 870]) {
      rerender({ width });
      await settle(100);
    }
    expect(native.readField).toHaveBeenCalledTimes(1);
    await settle(150);
    expect(native.readField.mock.calls.slice(1)).toEqual([['/repo', ['main'], 870, 700]]);
  });

  it('asks nothing while hidden, forgets the lit paths after ten seconds, and reads them whole when shown', async () => {
    const { result } = renderHook(() => useField(ASK));
    await settle(0);
    setVisibility('hidden');
    await settle(9_000);
    expect(result.current.lights.byPath.size).toBe(1);
    await settle(1_000);
    expect(result.current.lights).toEqual(NO_LIGHTS);
    expect(native.readFieldLights).toHaveBeenCalledTimes(1);
    setVisibility('visible');
    await settle(0);
    expect(native.readFieldLights.mock.calls.at(-1)).toEqual(['/repo', 1, null]);
    expect(result.current.lights.byPath.size).toBe(1);
  });
});

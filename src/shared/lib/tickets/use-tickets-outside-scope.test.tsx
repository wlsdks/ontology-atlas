import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AskedMap, TicketsOfLineOutput, TicketsOutsideScopeOutput } from '@/shared/contract/tickets';
import { clearArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { invokeOf } from '@/tests/helpers/fake-operations';

import { useTicketsOfLine } from './use-tickets-of-line';
import { useTicketsOutsideScope } from './use-tickets-outside-scope';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', async (original) => ({ ...(await original<object>()), invoke, isTauri: () => true }));
let isHidden = false;
beforeEach(() => {
  vi.useFakeTimers();
  isHidden = false;
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => (isHidden ? 'hidden' : 'visible'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  invoke.mockReset();
  clearArrivalMemory();
});

const MAP: AskedMap = { openId: 1, revision: 1, look: 0 };
const told = (compared: number): TicketsOutsideScopeOutput => ({
  kind: 'told', standing: { kind: 'no-line' }, parts: [], map: 'read', fewestTickets: 8, isKept: true, isMapHistoryKnown: true, calmer: [],
  basis: { days: 90, merged: compared, compared, withoutScope: 0, needsMap: 0, notReadable: 0, openTickets: 0, lastMergedAt: null },
});
const reading = (read: number): TicketsOutsideScopeOutput => ({ kind: 'reading', progress: { read, of: 30_000 } });
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function shop(first: TicketsOutsideScopeOutput) {
  const now = { answer: first, maps: [] as (AskedMap | null | undefined)[] };
  invoke.mockImplementation(invokeOf({
    tickets_outside_scope: ({ map }) => {
      now.maps.push(map);
      return now.answer;
    },
  }));
  return now;
}
const ask = (map: AskedMap | null = MAP) => renderHook((props: { map: AskedMap | null | undefined; stamp: string }) => useTicketsOutsideScope('/shop', props.map, props.stamp), { initialProps: { map, stamp: 's1' } as { map: AskedMap | null | undefined; stamp: string } });
const compared = (last: ReturnType<typeof useTicketsOutsideScope>['last']) => last?.told.basis.compared;

describe('where work left its scope', () => {
  it('is asked again each half second while tickets are read, and then rests until the stamp or the map moves', async () => {
    const now = shop(reading(1_200));
    const { result, rerender } = ask();
    await pass(0);
    expect(result.current).toMatchObject({ last: null, progress: { read: 1_200 } });
    await pass(499);
    expect(now.maps).toHaveLength(1);
    now.answer = told(9);
    await pass(1);
    expect(compared(result.current.last)).toBe(9);
    expect(result.current.progress).toBeNull();
    await pass(60_000);
    expect(now.maps).toHaveLength(2);
    rerender({ map: MAP, stamp: 's2' });
    await pass(0);
    expect(now.maps).toHaveLength(3);
    rerender({ map: { ...MAP, revision: 2 }, stamp: 's2' });
    await pass(0);
    expect(now.maps[3]).toEqual({ ...MAP, revision: 2 });
  });

  it('keeps the last answer while the next one is read, also past a visit elsewhere', async () => {
    const now = shop(told(9));
    const first = ask();
    await pass(0);
    now.answer = reading(3);
    first.rerender({ map: MAP, stamp: 's2' });
    await pass(0);
    expect(first.result.current).toMatchObject({ progress: null, unread: null });
    expect(compared(first.result.current.last)).toBe(9);
    first.unmount();
    const { result } = ask();
    expect(compared(result.current.last), 'before anything answered').toBe(9);
  });

  it('is not told of another map on the same repository, and stays while the same map moves', async () => {
    shop(told(9));
    const { result, rerender } = ask();
    await pass(0);
    invoke.mockImplementation(() => new Promise(() => {}));
    rerender({ map: { ...MAP, revision: 2, look: 1 }, stamp: 's1' });
    await pass(0);
    expect(compared(result.current.last)).toBe(9);
    rerender({ map: { ...MAP, openId: 2 }, stamp: 's1' });
    expect(result.current.last).toBeNull();
    rerender({ map: undefined, stamp: 's1' });
    expect(result.current.last, 'while the next map opens').toBeNull();
    rerender({ map: null, stamp: 's1' });
    expect(compared(result.current.last), 'where no map is open').toBe(9);
  });

  it('of a repository that was left is never told as that of the one after it', async () => {
    const answers = new Map<string, (answer: TicketsOutsideScopeOutput) => void>();
    invoke.mockImplementation(invokeOf({ tickets_outside_scope: ({ repositoryPath }) => new Promise<TicketsOutsideScopeOutput>((answer) => answers.set(repositoryPath, answer)) }));
    const { result, rerender } = renderHook(({ path }) => useTicketsOutsideScope(path, MAP, 's1'), { initialProps: { path: '/shop' } });
    await pass(0);
    rerender({ path: '/bakery' });
    await act(async () => answers.get('/shop')!(told(9)));
    expect(compared(result.current.last)).toBeUndefined();
    await pass(1_000);
    await act(async () => answers.get('/bakery')!(told(4)));
    expect(compared(result.current.last)).toBe(4);
  });

  it('asks nothing in a hidden window, and what fell due as it comes back', async () => {
    const now = shop(reading(1));
    ask();
    await pass(0);
    isHidden = true;
    await pass(10_000);
    expect(now.maps).toHaveLength(1);
    isHidden = false;
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await pass(0);
    expect(now.maps).toHaveLength(2);
  });

  it('asks nothing while the window still opens the map', async () => {
    const now = shop(told(9));
    const { rerender } = ask(null);
    await pass(0);
    expect(now.maps).toEqual([null]);
    rerender({ map: undefined, stamp: 's2' });
    await pass(1_000);
    expect(now.maps).toHaveLength(1);
  });

  it('asks by the newest map where it moved, and by folders alone once there is none newer', async () => {
    const now = shop({ kind: 'map-moved' });
    const { result, rerender } = ask();
    await pass(0);
    now.answer = told(9);
    rerender({ map: { ...MAP, revision: 2 }, stamp: 's1' });
    await pass(0);
    expect(result.current.last).toMatchObject({ isMapUnread: false, map: { revision: 2 } });

    now.answer = { kind: 'map-moved' };
    rerender({ map: { ...MAP, revision: 2 }, stamp: 's2' });
    await pass(1_000);
    now.maps = [];
    await act(async () => {
      await vi.advanceTimersByTimeAsync(999);
      now.answer = told(4);
      invoke.mockImplementation(invokeOf({ tickets_outside_scope: ({ map }) => { now.maps.push(map); return map ? { kind: 'map-moved' } : told(4); } }));
      await vi.advanceTimersByTimeAsync(1);
    });
    await pass(0);
    expect(now.maps.at(-1)).toBeNull();
    expect(result.current.last).toMatchObject({ isMapUnread: true, map: null });
    expect(compared(result.current.last)).toBe(4);

    invoke.mockImplementation(invokeOf({ tickets_outside_scope: () => told(6) }));
    act(() => result.current.askAgain());
    await pass(0);
    expect(result.current.last, 'a press asks for the map once more').toMatchObject({ isMapUnread: false, map: { revision: 2 } });
  });

  it('asks at once on a press', async () => {
    const now = shop({ kind: 'unread', why: 'unreadable' });
    const { result } = ask();
    await pass(0);
    now.answer = told(9);
    act(() => result.current.askAgain());
    await pass(0);
    expect(compared(result.current.last)).toBe(9);
  });

  it('says why there is no answer, asks again after a failed read, and keeps what it had beside one', async () => {
    const now = shop({ kind: 'unread', why: 'unreadable' });
    const { result, rerender } = ask();
    await pass(0);
    expect(result.current).toMatchObject({ last: null, unread: 'unreadable' });
    now.answer = told(9);
    await pass(10_000);
    expect(result.current).toMatchObject({ unread: null, isStale: false });
    now.answer = { kind: 'unread', why: 'unreadable' };
    rerender({ map: MAP, stamp: 's2' });
    await pass(0);
    expect(result.current).toMatchObject({ unread: null, isStale: true });
    expect(compared(result.current.last)).toBe(9);
  });
});

describe('the tickets of a line', () => {
  const line = (key: string) => ({ key, from: { kind: 'folder', folder: key }, to: null }) as const;
  const read = (skip: number, changed = 120): TicketsOfLineOutput => {
    const rows = Array.from({ length: Math.min(50, changed - skip) }, (_, at) => ({ kind: 'newer', number: `T-${skip + at + 1}` }) as const);
    return { kind: 'read', changed, of: 120, widened: 0, reasons: [], rows, hasMore: skip + rows.length < changed, map: 'read' };
  };

  it('come fifty at a time, and as many again when the stamp moves', async () => {
    const skips: number[] = [];
    invoke.mockImplementation(invokeOf({ tickets_of_line: ({ skip }) => { skips.push(skip); return read(skip); } }));
    const { result, rerender } = renderHook(({ stamp }) => useTicketsOfLine('/shop', line('src/orders'), null, stamp), { initialProps: { stamp: 's1' } });
    await pass(0);
    expect(result.current.read?.rows).toHaveLength(50);
    act(() => result.current.readMore());
    await pass(0);
    expect(result.current.read?.rows).toHaveLength(100);
    skips.length = 0;
    rerender({ stamp: 's2' });
    await pass(0);
    expect(skips).toEqual([0, 50]);
    act(() => result.current.readMore());
    await pass(0);
    expect(new Set(result.current.read?.rows.map((row) => row.kind === 'newer' && row.number)).size).toBe(120);
    expect(result.current.read?.hasMore).toBe(false);
  });

  it('are those of the line that is open, never of the one before', async () => {
    let answer = () => {};
    invoke.mockImplementation(invokeOf({
      tickets_of_line: async ({ from }) => {
        if (from.kind === 'folder' && from.folder === 'slow') await new Promise<void>((resolve) => { answer = resolve; });
        return read(0, from.kind === 'folder' && from.folder === 'slow' ? 3 : 7);
      },
    }));
    const { result, rerender } = renderHook(({ key }) => useTicketsOfLine('/shop', line(key), null, 's1'), { initialProps: { key: 'slow' } });
    await pass(0);
    rerender({ key: 'quick' });
    await pass(0);
    expect(result.current.read).toBeNull();
    await act(async () => { answer(); });
    await pass(0);
    expect(result.current.read?.changed).toBe(7);
  });

  it('say why they were not read, and are read again on a press', async () => {
    let isBroken = true;
    invoke.mockImplementation(invokeOf({ tickets_of_line: () => (isBroken ? { kind: 'unread', why: 'unreadable' } : read(0, 2)) }));
    const { result } = renderHook(() => useTicketsOfLine('/shop', line('src/orders'), null, 's1'));
    await pass(0);
    expect(result.current).toMatchObject({ read: null, unread: 'unreadable' });
    isBroken = false;
    act(() => result.current.readAgain());
    await pass(0);
    expect(result.current).toMatchObject({ unread: null, read: { changed: 2 } });
  });
});

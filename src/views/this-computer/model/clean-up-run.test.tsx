import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import type { CleanUpRow, ClearableOther } from './clean-up-rows';
import { pressAgain, pressCleanUp, takeOtherSize, takeOwnSizes, useCleanUpRun } from './clean-up-run';

const { pressClear, clearOther, freeOnceSettled, removeShown, stops, hears } = vi.hoisted(() => ({ hears: { cleanup: (_: unknown) => {} }, removeShown: vi.fn(), pressClear: vi.fn(), clearOther: vi.fn(), freeOnceSettled: vi.fn(), stops: new Set<() => void>() }));
/** A Stop on whatever screen. */
const pressStop = () => stops.forEach((heard) => heard());
vi.mock('@/widgets/work-monitor', () => ({ removeShown, pressClear, clearOther, freeOnceSettled, followStops: (heard: () => void) => { stops.add(heard); return () => stops.delete(heard); }, rereadWorktrees: () => {}, followCleanup: (heard: (now: unknown) => void) => { hears.cleanup = heard; return () => {}; }, IDLE_CLEANUP: { phase: 'idle', rows: [] } }));

const row = { id: 'large', planKey: null, name: 'large', path: '/large', bytes: 1, parts: null, line: null, server: null, branch: null, lastCommitAtMs: null, isMerged: false } satisfies CleanUpRow;

const cameTo = (came: string, code: string | null = null) => ({ came, code });

beforeEach(() => void freeOnceSettled.mockResolvedValue(0));

it.each([['busy', 'waiting'], ['stopped', 'waiting'], ['nothing', 'stays'], ['refused', 'failed'], ['changed', 'changed']])('after a clear that came to %s a row is %s', async (came, status) => {
  pressClear.mockResolvedValue(cameTo(came));
  await act(() => pressCleanUp('/shop', { merged: [], branches: [], cache: [row], kept: [], others: [], readingId: 'shown' }, 0));
  const { result } = renderHook(() => useCleanUpRun('/shop'));
  expect(result.current.run?.turns.get('large')?.status).toBe(status);
});

const [A, B, C] = ['/a', '/b', '/c'].map((path) => ({ ...row, id: path, name: path, path, readingId: `reading of ${path}` })) as [ClearableOther, ClearableOther, ClearableOther];
const withOthers = { merged: [], branches: [], cache: [row], kept: [], others: [A, B, C], readingId: 'shown' };
const statuses = () => {
  const { result } = renderHook(() => useCleanUpRun('/shop'));
  return ['large', '/a', '/b', '/c'].map((id) => result.current.run?.turns.get(id)?.status);
};
const DONE = { kind: 'done', did: { extent: 'whole', freeBytes: null } };
const cleared = (_: string, __: string, onTurn: (turn: unknown) => void) => {
  onTurn({ worktreeIds: ['main', 'one'], n: 0, became: DONE });
  onTurn({ worktreeIds: ['main', 'one'], n: 1, became: DONE });
  return Promise.resolve(cameTo('began'));
};

it('clears each other repository after its own, and a refusal of one holds none of the rest back', async () => {
  const order: string[] = [];
  pressClear.mockImplementation(async (_: string, { worktreeIds }: { worktreeIds: string[] }) => { order.push(...worktreeIds); return cameTo('refused', 'no-room'); });
  clearOther.mockImplementation((path: string, readingId: string, onTurn: never) => { order.push(path); return path === '/b' ? Promise.resolve(cameTo('refused')) : cleared(path, readingId, onTurn); });
  await act(() => pressCleanUp('/shop', withOthers, 0));
  expect(order).toEqual(['large', '/a', '/b', '/c']);
  expect(statuses()).toEqual(['failed', 'cleared', 'failed', 'cleared']);
});

it('begins no other repository after a stop, calls none of them failed, and goes on with those alone', async () => {
  pressClear.mockResolvedValue(cameTo('nothing'));
  clearOther.mockReset();
  clearOther.mockImplementation(async (path: string, readingId: string, onTurn: never) => { if (path === '/a') pressStop(); return cleared(path, readingId, onTurn); });
  await act(() => pressCleanUp('/shop', withOthers, 0));
  expect(statuses()).toEqual(['stays', 'cleared', 'waiting', 'waiting']);
  clearOther.mockReset();
  clearOther.mockImplementation(cleared);
  await act(() => pressAgain());
  expect(clearOther.mock.calls.map(([path, readingId]) => [path, readingId])).toEqual([['/b', 'reading of /b'], ['/c', 'reading of /c']]);
});

it.each([
  ['a Stop on another screen in the last folder', async () => { pressStop(); return cameTo('began'); }],
  ['a clear that answers it was stopped', async () => cameTo('stopped')],
  ['a folder that says it was stopped', async (_: string, { onTurn }: { onTurn: (turn: unknown) => void }) => {
    onTurn({ worktreeIds: ['large'], n: 0, became: { kind: 'not-done', failure: { code: 'build-output-stopped' } } });
    return cameTo('began');
  }],
])('begins no other repository after %s', async (_, clear) => {
  clearOther.mockReset();
  pressClear.mockImplementation(clear);
  await act(() => pressCleanUp('/shop', withOthers, 0));
  expect(clearOther).not.toHaveBeenCalled();
});

it('tells no gain where the disk could not be read after the end', async () => {
  pressClear.mockResolvedValue(cameTo('began'));
  freeOnceSettled.mockResolvedValue(null);
  await act(() => pressCleanUp('/shop', { ...withOthers, others: [] }, 5));
  expect(renderHook(() => useCleanUpRun('/shop')).result.current.run?.gainedBytes).toBeNull();
});

it('keeps the ended press where the size of one is known no more, with why another failed, and presses nothing by itself', async () => {
  pressClear.mockReset();
  clearOther.mockReset();
  pressClear.mockResolvedValue(cameTo('changed'));
  clearOther.mockImplementation((path: string, readingId: string, onTurn: never) => (path === '/a' ? cleared(path, readingId, onTurn) : Promise.resolve(path === '/b' ? cameTo('changed') : cameTo('refused', 'no-room'))));
  await act(() => pressCleanUp('/shop', withOthers, 5));
  expect(statuses()).toEqual(['changed', 'cleared', 'changed', 'failed']);
  const { result } = renderHook(() => useCleanUpRun('/shop'));
  expect(result.current.run?.turns.get('/c')?.code).toBe('no-room');

  act(() => {
    takeOwnSizes({ ...withOthers, cache: [{ ...row, bytes: 7 }, { ...row, id: 'new' }], readingId: 'again' });
    takeOtherSize('/b', { ...B, bytes: 8, readingId: 'b again' });
  });
  expect(statuses()).toEqual(['waiting', 'cleared', 'waiting', 'failed']);
  expect(result.current.run?.rows.cache.map(({ id, bytes }) => [id, bytes]), 'only what the press meant').toEqual([['large', 7]]);
  expect([pressClear.mock.calls.length, clearOther.mock.calls.length]).toEqual([1, 3]);

  await act(() => pressAgain());
  expect(pressClear.mock.calls[1]![1]).toMatchObject({ readingId: 'again', worktreeIds: ['large'] });
  expect(clearOther.mock.calls.slice(3).map(([path, readingId]) => [path, readingId])).toEqual([['/b', 'b again'], ['/c', 'reading of /c']]);
});

it('adds the gain of each press, and none of what came or went between them', async () => {
  pressClear.mockResolvedValue(cameTo('refused'));
  // The page read 12 free; a build took 7 of it before the press.
  freeOnceSettled.mockResolvedValueOnce(5).mockResolvedValue(9);
  await act(() => pressCleanUp('/shop', { ...withOthers, others: [] }, 12));
  freeOnceSettled.mockResolvedValueOnce(2).mockResolvedValue(8);
  await act(() => pressAgain());
  expect(renderHook(() => useCleanUpRun('/shop')).result.current.run?.gainedBytes).toBe(4 + 6);
});

it('ends the removal at a Stop, clears nothing after it, and goes on with what is left', async () => {
  const merged = { ...row, id: 'done', planKey: 'branch:done' };
  pressClear.mockReset();
  removeShown.mockImplementation(async (_: string, __: unknown, signal: AbortSignal) => {
    pressStop();
    return { came: signal.aborted ? 'stopped' : 'over', free: null };
  });
  await act(() => pressCleanUp('/shop', { ...withOthers, merged: [merged], others: [] }, 5));
  const { result } = renderHook(() => useCleanUpRun('/shop'));
  expect(result.current.run).toMatchObject({ phase: 'ended', isStopWanted: true });
  expect(removeShown.mock.calls[0]![2]).toMatchObject({ aborted: true });
  expect(pressClear).not.toHaveBeenCalled();
  removeShown.mockResolvedValue({ came: 'over', free: null });
  pressClear.mockResolvedValue(cameTo('began'));
  await act(() => pressAgain());
  expect(removeShown.mock.calls[1]![1]).toEqual(new Map([['branch:done', true]]));
  expect(pressClear).toHaveBeenCalledTimes(1);
});

it('asks for no removal where a Stop came while the free space was read', async () => {
  removeShown.mockClear();
  pressClear.mockClear();
  freeOnceSettled.mockImplementationOnce(async () => {
    pressStop();
    return 5;
  });
  await act(() => pressCleanUp('/shop', { ...withOthers, merged: [{ ...row, id: 'done', planKey: 'branch:done' }] }, 5));
  expect([removeShown.mock.calls.length, pressClear.mock.calls.length]).toEqual([0, 0]);
  expect(renderHook(() => useCleanUpRun('/shop')).result.current.run).toMatchObject({ phase: 'ended', isStopWanted: true });
});

it('says of a worktree put back between two presses that it was put back, not that it is merged', async () => {
  const [back, left] = ['back', 'left'].map((id): CleanUpRow => ({ ...row, id, planKey: `branch:${id}`, line: { kind: 'inBase' } }));
  removeShown.mockImplementationOnce(async () => {
    hears.cleanup({ isOnPage: true, root: '/shop', phase: 'done', rows: [{ item: { key: 'branch:back' }, status: 'putBack' }, { item: { key: 'branch:left' }, status: 'kept', code: 'cleanup-stopped' }] });
    pressStop();
    return { came: 'stopped', free: null };
  });
  await act(() => pressCleanUp('/shop', { ...withOthers, merged: [back!, left!], others: [] }, 5));
  removeShown.mockResolvedValue({ came: 'over', free: null });
  await act(() => pressAgain());
  const { rows } = renderHook(() => useCleanUpRun('/shop')).result.current.run!;
  expect(rows.merged.map(({ id }) => id)).toEqual(['left']);
  expect(rows.kept.map(({ id, line }) => [id, line])).toEqual([['back', { kind: 'word', word: 'putBack', reason: null }]]);
});

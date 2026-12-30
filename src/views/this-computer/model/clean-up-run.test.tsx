import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import type { CleanUpRow, ClearableOther } from './clean-up-rows';
import { pressAgain, pressCleanUp, useCleanUpRun } from './clean-up-run';

const { pressClear, clearOther, freeOnceSettled, stops } = vi.hoisted(() => ({ pressClear: vi.fn(), clearOther: vi.fn(), freeOnceSettled: vi.fn(), stops: new Set<() => void>() }));
/** A Stop on whatever screen. */
const pressStop = () => stops.forEach((heard) => heard());
vi.mock('@/widgets/work-monitor', () => ({ pressClear, clearOther, freeOnceSettled, followStops: (heard: () => void) => { stops.add(heard); return () => stops.delete(heard); }, rereadWorktrees: () => {}, followCleanup: () => () => {}, IDLE_CLEANUP: {} }));

const row = { id: 'large', planKey: null, name: 'large', path: '/large', bytes: 1, parts: null, line: null, server: null, branch: null, lastCommitAtMs: null, isMerged: false } satisfies CleanUpRow;

beforeEach(() => void freeOnceSettled.mockResolvedValue(0));

it.each([['busy', 'waiting'], ['stopped', 'waiting'], ['nothing', 'stays'], ['refused', 'failed']])('after a clear that came to %s a row is %s', async (came, status) => {
  pressClear.mockResolvedValue(came);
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
  return Promise.resolve('began');
};

it('clears each other repository after its own, and a refusal of one holds none of the rest back', async () => {
  const order: string[] = [];
  pressClear.mockImplementation(async (_: string, { worktreeIds }: { worktreeIds: string[] }) => { order.push(...worktreeIds); return 'refused'; });
  clearOther.mockImplementation((path: string, readingId: string, onTurn: never) => { order.push(path); return path === '/b' ? Promise.resolve('refused') : cleared(path, readingId, onTurn); });
  await act(() => pressCleanUp('/shop', withOthers, 0));
  expect(order).toEqual(['large', '/a', '/b', '/c']);
  expect(statuses()).toEqual(['failed', 'cleared', 'failed', 'cleared']);
});

it('begins no other repository after a stop, calls none of them failed, and goes on with those alone', async () => {
  pressClear.mockResolvedValue('nothing');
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
  ['a Stop on another screen in the last folder', async () => { pressStop(); return 'began'; }],
  ['a clear that answers it was stopped', async () => 'stopped'],
  ['a folder that says it was stopped', async (_: string, { onTurn }: { onTurn: (turn: unknown) => void }) => {
    onTurn({ worktreeIds: ['large'], n: 0, became: { kind: 'not-done', failure: { code: 'build-output-stopped' } } });
    return 'began';
  }],
])('begins no other repository after %s', async (_, clear) => {
  clearOther.mockReset();
  pressClear.mockImplementation(clear);
  await act(() => pressCleanUp('/shop', withOthers, 0));
  expect(clearOther).not.toHaveBeenCalled();
});

it('tells no gain where the disk could not be read after the end', async () => {
  pressClear.mockResolvedValue('began');
  freeOnceSettled.mockResolvedValue(null);
  await act(() => pressCleanUp('/shop', { ...withOthers, others: [] }, 5));
  expect(renderHook(() => useCleanUpRun('/shop')).result.current.run?.gainedBytes).toBeNull();
});

it.each([
  ['its own', 'changed', cleared, 0],
  ['another repository', 'nothing', (path: string, readingId: string, onTurn: never) => (path === '/b' ? Promise.resolve('changed') : cleared(path, readingId, onTurn)), 4],
])('ends with the sizes to be measured again where those of %s are known no more, and presses nothing by itself', async (_, own, other, gained) => {
  pressClear.mockReset();
  clearOther.mockReset();
  pressClear.mockResolvedValue(own);
  clearOther.mockImplementation(own === 'changed' ? () => Promise.resolve('nothing') : other);
  freeOnceSettled.mockResolvedValue(9);
  await act(() => pressCleanUp('/shop', withOthers, 5));
  const { result } = renderHook(() => useCleanUpRun('/shop'));
  expect(result.current).toMatchObject({ run: null, changed: { others: ['/a', '/b', '/c'], gainedBytes: gained === 0 ? null : gained } });
  expect(pressClear).toHaveBeenCalledTimes(1);
  expect(pressClear.mock.calls[0]![1]).toMatchObject({ readingId: 'shown' });
  expect(clearOther).toHaveBeenCalledTimes(3);
});

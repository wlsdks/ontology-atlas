import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import type { CleanUpRow } from './clean-up-rows';
import { pressAgain, pressCleanUp, stopCleanUp, useCleanUpRun } from './clean-up-run';

const { pressClear, clearOther } = vi.hoisted(() => ({ pressClear: vi.fn(), clearOther: vi.fn() }));
vi.mock('@/widgets/work-monitor', () => ({ pressClear, clearOther, pressStop: () => Promise.resolve(), otherOnceSettled: () => Promise.resolve(), freeOnceSettled: () => Promise.resolve(0), rereadWorktrees: () => {}, followCleanup: () => () => {}, IDLE_CLEANUP: {} }));

const row = { id: 'large', planKey: null, name: 'large', path: '/large', bytes: 1, parts: null, line: null, server: null, branch: null, lastCommitAtMs: null, isMerged: false } satisfies CleanUpRow;

it.each([['busy', 'waiting'], ['stopped', 'waiting'], ['nothing', 'stays'], ['refused', 'failed']])('after a clear that came to %s a row is %s', async (came, status) => {
  pressClear.mockResolvedValue(came);
  await act(() => pressCleanUp('/shop', { merged: [], branches: [], cache: [row], kept: [], others: [] }, 0));
  const { result } = renderHook(() => useCleanUpRun('/shop'));
  expect(result.current.run?.turns.get('large')?.status).toBe(status);
});

const [A, B, C] = ['/a', '/b', '/c'].map((path) => ({ ...row, id: path, name: path, path })) as [CleanUpRow, CleanUpRow, CleanUpRow];
const withOthers = { merged: [], branches: [], cache: [row], kept: [], others: [A, B, C] };
const statuses = () => {
  const { result } = renderHook(() => useCleanUpRun('/shop'));
  return ['large', '/a', '/b', '/c'].map((id) => result.current.run?.turns.get(id)?.status);
};
const DONE = { kind: 'done', did: { extent: 'whole', freeBytes: null } };
const cleared = (_: string, onTurn: (turn: unknown) => void) => {
  onTurn({ worktreeIds: ['main', 'one'], n: 0, became: DONE });
  onTurn({ worktreeIds: ['main', 'one'], n: 1, became: DONE });
  return Promise.resolve('began');
};

it('clears each other repository after its own, and a refusal of one holds none of the rest back', async () => {
  const order: string[] = [];
  pressClear.mockImplementation(async (_: string, { worktreeIds }: { worktreeIds: string[] }) => { order.push(...worktreeIds); return 'refused'; });
  clearOther.mockImplementation((path: string, onTurn: never) => { order.push(path); return path === '/b' ? Promise.resolve('refused') : cleared(path, onTurn); });
  await act(() => pressCleanUp('/shop', withOthers, 0));
  expect(order).toEqual(['large', '/a', '/b', '/c']);
  expect(statuses()).toEqual(['failed', 'cleared', 'failed', 'cleared']);
});

it('begins no other repository after a stop, calls none of them failed, and goes on with those alone', async () => {
  pressClear.mockResolvedValue('nothing');
  clearOther.mockReset();
  clearOther.mockImplementation(async (path: string, onTurn: never) => { if (path === '/a') await stopCleanUp(); return cleared(path, onTurn); });
  await act(() => pressCleanUp('/shop', withOthers, 0));
  expect(statuses()).toEqual(['stays', 'cleared', 'waiting', 'waiting']);
  clearOther.mockReset();
  clearOther.mockImplementation(cleared);
  await act(() => pressAgain());
  expect(clearOther.mock.calls.map(([path]) => path)).toEqual(['/b', '/c']);
});

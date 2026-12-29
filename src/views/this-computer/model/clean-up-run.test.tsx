import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import type { CleanUpRow } from './clean-up-rows';
import { pressCleanUp, useCleanUpRun } from './clean-up-run';

const pressClear = vi.hoisted(() => vi.fn());
vi.mock('@/widgets/work-monitor', () => ({ pressClear, freeOnceSettled: () => Promise.resolve(0), rereadWorktrees: () => {}, followCleanup: () => () => {}, IDLE_CLEANUP: {} }));

const row = { id: 'large', planKey: null, name: 'large', path: '/large', bytes: 1, line: null, server: null } satisfies CleanUpRow;

it.each([['busy', 'waiting'], ['stopped', 'waiting'], ['nothing', 'stays'], ['refused', 'failed']])('after a clear that came to %s a row is %s', async (came, status) => {
  pressClear.mockResolvedValue(came);
  await act(() => pressCleanUp('/shop', { merged: [], branches: [], cache: [row], kept: [] }, 0));
  const { result } = renderHook(() => useCleanUpRun('/shop'));
  expect(result.current.run?.turns.get('large')?.status).toBe(status);
});

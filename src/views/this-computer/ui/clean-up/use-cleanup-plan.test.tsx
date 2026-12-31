import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import type { CleanupPlan } from '@/shared/contract/work-status';

import { useCleanupPlan } from './use-cleanup-plan';

const asked = vi.hoisted(() => ({ plans: [] as ((plan: unknown) => void)[], fetches: [] as ((plan: unknown) => void)[] }));
vi.mock('@/shared/lib/work-status/tauri-cleanup', () => ({ readCleanupPlan: () => new Promise((resolve) => { asked.plans.push((value) => resolve({ kind: 'ok', value })); }) }));
vi.mock('@/widgets/work-monitor', () => ({ fetchCleanupPlan: () => new Promise((resolve) => { asked.fetches.push(resolve); }) }));

const planOf = (baseBranch: string): CleanupPlan => ({ stopId: 'stop', baseBranch, fetch: 'fetched', fetchedAt: null, remove: [], kept: [] });
const answer = (to: 'plans' | 'fetches', at: number, baseBranch: string) => act(async () => asked[to][at]!(planOf(baseBranch)));
const opened = () => renderHook(({ root, madeOf }) => useCleanupPlan(root, true, madeOf), { initialProps: { root: '/shop', madeOf: 'one' } });

beforeEach(() => {
  asked.plans.length = 0;
  asked.fetches.length = 0;
});

it('shows the first plan that arrives and then the newer one, with none in between', async () => {
  const { result, rerender } = opened();
  await act(async () => undefined);
  rerender({ root: '/shop', madeOf: 'two' });
  rerender({ root: '/shop', madeOf: 'three' });
  await answer('plans', 0, 'first');
  expect(result.current).toMatchObject({ isAnswered: true, plan: { baseBranch: 'first' } });
  expect(asked.plans).toHaveLength(2);
  await answer('plans', 1, 'newest');
  expect(result.current.plan?.baseBranch).toBe('newest');
});

it('keeps what a fetch told over an ask that began before it, and over another folder', async () => {
  const { result } = opened();
  await act(async () => undefined);
  act(() => void result.current.fetchPlan());
  await answer('fetches', 0, 'fetched');
  await answer('plans', 0, 'before the fetch');
  expect(result.current.plan?.baseBranch).toBe('fetched');

  const other = opened();
  await act(async () => undefined);
  other.rerender({ root: '/other', madeOf: 'one' });
  await answer('plans', 1, 'of the folder that was left');
  expect(other.result.current.isAnswered).toBe(false);
});

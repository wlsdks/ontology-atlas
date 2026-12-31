import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { TicketsSearchOutput } from '@/shared/contract/tickets';
import { invokeOf } from '@/tests/helpers/fake-operations';

import { useTicketsOfConcept } from './use-tickets-of-concept';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', async (original) => ({ ...(await original<object>()), invoke, isTauri: () => true }));
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  vi.useRealTimers();
  invoke.mockReset();
});

const MAP = { openId: 1, revision: 1, look: 0 };
const read = (...numbers: string[]): TicketsSearchOutput => ({ kind: 'read', rows: numbers.map((number) => ({ kind: 'newer', number })), hasMore: false, isStillReading: false });
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function shop(first: TicketsSearchOutput) {
  const now = { answer: first, asked: 0 };
  invoke.mockImplementation(invokeOf({
    tickets_search: () => {
      now.asked += 1;
      return now.answer;
    },
  }));
  return now;
}

it('asks again after each read that failed, and keeps what it had beside one', async () => {
  const now = shop({ kind: 'unread', why: 'unreadable' });
  const { result, rerender } = renderHook(({ stamp }) => useTicketsOfConcept('/shop', 'pay', MAP, stamp), { initialProps: { stamp: 's1' } });
  await pass(0);
  expect(result.current).toMatchObject({ rows: null, hasFailed: true });
  await pass(10_000);
  expect(now.asked, 'a second failure is no end').toBe(2);
  now.answer = read('T-2', 'T-1');
  await pass(10_000);
  expect(result.current).toMatchObject({ rows: [{ number: 'T-2' }, { number: 'T-1' }], hasFailed: false });
  await pass(60_000);
  expect(now.asked, 'a whole answer is not asked for again').toBe(3);

  now.answer = { kind: 'unread', why: 'unreadable' };
  rerender({ stamp: 's2' });
  await pass(0);
  expect(result.current).toMatchObject({ rows: [{ number: 'T-2' }, { number: 'T-1' }], hasFailed: true });
});

it('asks again soon where the map moved under it, and says nothing failed', async () => {
  const now = shop({ kind: 'map-moved' });
  const { result } = renderHook(() => useTicketsOfConcept('/shop', 'pay', MAP, 's1'));
  await pass(0);
  expect(result.current).toMatchObject({ rows: null, hasFailed: false });
  now.answer = read('T-2');
  await pass(1_000);
  expect(result.current.rows).toHaveLength(1);
});

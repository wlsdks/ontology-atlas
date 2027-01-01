import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TicketInTime, TicketsOverTimeInput, TicketsOverTimeOutput } from '@/shared/contract/tickets';
import { clearArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { invokeOf } from '@/tests/helpers/fake-operations';

import { useTicketsOverTime } from './use-tickets-over-time';
import { LOOK_MS } from './use-tickets';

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

const DAYS = ['2026-12-31T00:00:00.000Z'];
const ticket = (number: number, endedAt: string): TicketInTime => ({ number: `T-${number}`, title: 'Keep the cart', state: 'merged', agent: null, beganAt: '2026-12-01T00:00:00.000Z', endedAt, waitingSinceAt: null, left: 0, leftForPerson: 0, lines: { kind: 'read', added: 9 } });
const told = (tickets: TicketInTime[], patch: Partial<Extract<TicketsOverTimeOutput, { kind: 'told' }>> = {}): TicketsOverTimeOutput => ({ kind: 'told', tickets, rewrites: [], others: [], hasOlder: false, reading: 0, days: [], forPerson: { count: 0, lines: [] }, isStillReading: false, ...patch });
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function shop(answer: (input: TicketsOverTimeInput) => TicketsOverTimeOutput) {
  const now = { answer, asked: [] as TicketsOverTimeInput[] };
  invoke.mockImplementation(invokeOf({
    tickets_over_time: (input) => {
      now.asked.push(input);
      return now.answer(input);
    },
  }));
  return now;
}
const ask = () => renderHook((props: { untilAt: string | null; stamp: string }) => useTicketsOverTime('/shop', { ...props, dayStarts: DAYS }), { initialProps: { untilAt: null, stamp: 's1' } as { untilAt: string | null; stamp: string } });
const numbers = ({ pages }: ReturnType<typeof useTicketsOverTime>) => pages.map((page) => page.told.tickets.map(({ number }) => number).join());

describe('the tickets in time', () => {
  it('are asked for again while Git is asked about them, and then rest until the stamp moves', async () => {
    const now = shop(() => told([ticket(3, '2026-12-30T09:00:00.000Z')], { reading: 1 }));
    const { result, rerender } = ask();
    await pass(0);
    expect(numbers(result.current)).toEqual(['T-3']);
    now.answer = () => told([ticket(3, '2026-12-30T09:00:00.000Z')]);
    await pass(LOOK_MS);
    await pass(60_000);
    expect(now.asked).toHaveLength(2);
    rerender({ untilAt: null, stamp: 's2' });
    await pass(0);
    expect(now.asked).toHaveLength(3);
  });

  it('are not asked for while the page is hidden', async () => {
    const now = shop(() => told([], { isStillReading: true }));
    ask();
    await pass(0);
    isHidden = true;
    await pass(60_000);
    expect(now.asked.length).toBeLessThanOrEqual(2);
  });

  it('go on with the older ones from the last that was told, which are then not asked for again', async () => {
    const pages: Record<string, TicketsOverTimeOutput> = {
      now: told([ticket(3, '2026-12-30T09:00:00.000Z'), ticket(2, '2026-12-29T09:00:00.000Z')], { hasOlder: true }),
      '2026-12-29T09:00:00.000Z': told([ticket(2, '2026-12-29T09:00:00.000Z'), ticket(1, '2026-12-28T09:00:00.000Z')]),
    };
    const now = shop(({ untilAt }) => pages[untilAt ?? 'now']!);
    const { result, rerender } = ask();
    await pass(0);
    act(() => result.current.readOlder());
    await pass(0);
    expect(numbers(result.current)).toEqual(['T-3,T-2', 'T-2,T-1']);
    expect(now.asked.at(-1), 'the days are of the first page').toMatchObject({ untilAt: '2026-12-29T09:00:00.000Z', dayStarts: [] });
    act(() => result.current.readOlder());
    now.asked.length = 0;
    rerender({ untilAt: null, stamp: 's2' });
    await pass(0);
    expect(now.asked.map(({ untilAt }) => untilAt)).toEqual([null]);
    expect(numbers(result.current)).toHaveLength(2);
  });

  it('stand from before where they cannot be read again, and say so', async () => {
    const now = shop(() => told([ticket(3, '2026-12-30T09:00:00.000Z')]));
    const { result, rerender } = ask();
    await pass(0);
    now.answer = () => ({ kind: 'unread', why: 'unreadable' });
    rerender({ untilAt: null, stamp: 's2' });
    await pass(0);
    expect(result.current).toMatchObject({ isStale: true, unread: null });
    expect(numbers(result.current)).toEqual(['T-3']);
  });

  it('say why there are none', async () => {
    shop(() => ({ kind: 'unread', why: 'not-granted' }));
    const { result } = ask();
    await pass(0);
    expect(result.current).toMatchObject({ pages: [], unread: 'not-granted' });
  });
});

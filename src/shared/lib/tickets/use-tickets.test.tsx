import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { OpenedTicket, TicketsListOutput } from '@/shared/contract/tickets';
import { invokeOf } from '@/tests/helpers/fake-operations';

import { useOpenTicket, useTickets } from './use-tickets';

const invoke = vi.hoisted(() => ({ now: (_command: string, _input?: unknown): Promise<unknown> => Promise.reject(new Error('nothing answers')) }));
vi.mock('@tauri-apps/api/core', async (original) => ({ ...(await original<object>()), invoke: (command: string, input?: unknown) => invoke.now(command, input) }));

const REPOSITORY = '/shop';
const listed = (stamp: string): TicketsListOutput => ({ kind: 'read', rows: [], keeps: { groups: [] }, withoutTicket: [], older: 0, isStillReading: false, map: 'not-asked', stamp });
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const show = (state: DocumentVisibilityState) =>
  act(async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
    document.dispatchEvent(new Event('visibilitychange'));
  });

function rust() {
  const folder = { stamp: 'a', answer: (): TicketsListOutput | null => listed(folder.stamp), stamps: 0, lists: 0 };
  invoke.now = invokeOf({
    tickets_stamp: () => {
      folder.stamps += 1;
      return { stamp: folder.stamp };
    },
    tickets_list: () => {
      folder.lists += 1;
      return folder.answer() ?? { refused: { code: 'deadline-passed', class: 'not-now', retry: { kind: 'never' } } };
    },
  });
  return folder;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('reads the tickets again when one is written, and otherwise only looks at the stamp', async () => {
  const folder = rust();
  const { result } = renderHook(() => useTickets(REPOSITORY, null));
  await pass(6_000);
  expect(result.current.value).toEqual(listed('a'));
  expect(folder.stamps).toBeGreaterThan(3);
  expect(folder.lists).toBe(1);
  folder.stamp = 'b';
  await pass(1_500);
  expect(result.current.value).toEqual(listed('b'));
});

it('goes back to its usual pace where the line of an opened ticket does not come', async () => {
  let opens = 0;
  invoke.now = invokeOf({
    tickets_stamp: () => ({ stamp: 'a' }),
    ticket_open: () => {
      opens += 1;
      return { kind: 'open', ticket: { isLineAwaited: true } as OpenedTicket };
    },
  });
  renderHook(() => useOpenTicket(REPOSITORY, 'T-1', null));
  await pass(30_000);
  expect(opens).toBeGreaterThan(3);
  expect(opens).toBeLessThanOrEqual(7);
});

it('asks for an opened ticket again soon while the line it is to settle is not known, and then at its usual pace', async () => {
  let opens = 0;
  invoke.now = invokeOf({
    tickets_stamp: () => ({ stamp: 'a' }),
    ticket_open: () => {
      opens += 1;
      return { kind: 'open', ticket: { isLineAwaited: opens < 3 } as OpenedTicket };
    },
  });
  renderHook(() => useOpenTicket(REPOSITORY, 'T-1', null));
  await pass(4_500);
  expect(opens).toBe(3);
  await pass(6_000);
  expect(opens).toBe(3);
});

it('asks nothing of a hidden window or without a repository, and reads whole as the window comes back', async () => {
  const folder = rust();
  renderHook(() => useTickets(null, null));
  await pass(5_000);
  expect(folder.stamps).toBe(0);
  const { unmount } = renderHook(() => useTickets(REPOSITORY, null));
  await pass(0);
  await show('hidden');
  const { stamps, lists } = folder;
  await pass(60_000);
  expect(folder.stamps).toBe(stamps);
  await show('visible');
  await pass(0);
  expect(folder.lists).toBe(lists + 1);
  await act(async () => void window.dispatchEvent(new Event('focus')));
  await pass(1_500);
  expect(folder.lists, 'a ticket edited by hand moves no stamp').toBe(lists + 2);
  unmount();
  const seen = folder.stamps;
  await pass(60_000);
  expect(folder.stamps).toBe(seen);
});

it.each([
  ['refused', null],
  ['unreadable', { kind: 'unread', why: 'unreadable' } as const],
])('keeps the tickets of before when the next read is %s, and says so', async (_, answer) => {
  const folder = rust();
  const { result } = renderHook(() => useTickets(REPOSITORY, null));
  await pass(0);
  folder.answer = () => answer;
  folder.stamp = 'b';
  await pass(1_500);
  expect(result.current).toEqual({ value: listed('a'), isOld: true, hasFailed: true });
});

it('hands on why the tickets cannot be read where none were read before', async () => {
  const folder = rust();
  folder.answer = () => ({ kind: 'unread', why: 'unreadable' });
  const { result } = renderHook(() => useTickets(REPOSITORY, null));
  await pass(0);
  expect(result.current.value).toEqual({ kind: 'unread', why: 'unreadable' });
});

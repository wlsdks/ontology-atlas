import { renderHook, waitFor, act } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import type { RowRead } from '@/shared/contract/tickets';

import { invokeOf } from '@/tests/helpers/fake-operations';

import { useTicketSearch } from './use-ticket-search';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', async (original) => ({ ...(await original<object>()), invoke, isTauri: () => true }));
afterEach(() => invoke.mockReset());

const found = (...numbers: string[]): RowRead[] => numbers.map((number) => ({ kind: 'newer', number }));

it('asks once the words settle, goes on while old tickets are read, and adds the next rows', async () => {
  let asked = 0;
  invoke.mockImplementation(invokeOf({
    tickets_search: ({ text, skip }) => {
      asked += 1;
      if (skip > 0) return { kind: 'read', rows: found(`${text}-later`), hasMore: false, isStillReading: false };
      return { kind: 'read', rows: found(`${text}-first`), hasMore: true, isStillReading: asked === 1 };
    },
  }));
  const { result, rerender } = renderHook(({ text }) => useTicketSearch('/repo', text, null), { initialProps: { text: '' } });
  expect(result.current.rows).toBeNull();
  expect(asked).toBe(0);

  rerender({ text: ' menu ' });
  await waitFor(() => expect(result.current.rows).toEqual(found('menu-first')));
  await waitFor(() => expect(result.current.isStillReading).toBe(false));
  expect(asked).toBe(2);

  act(() => result.current.readMore());
  await waitFor(() => expect(result.current.rows).toEqual(found('menu-first', 'menu-later')));
  rerender({ text: '' });
  await waitFor(() => expect(result.current.rows).toBeNull());
});

it('keeps the pages a person opened while old tickets are still read', async () => {
  let asked = 0;
  invoke.mockImplementation(invokeOf({
    tickets_search: ({ skip }) => {
      asked += 1;
      return { kind: 'read', rows: found(`row-${skip}`), hasMore: skip < 2, isStillReading: asked < 6 };
    },
  }));
  const { result } = renderHook(() => useTicketSearch('/repo', 'menu', null));
  await waitFor(() => expect(result.current.rows).toEqual(found('row-0')));
  act(() => result.current.readMore());
  await waitFor(() => expect(result.current.rows).toEqual(found('row-0', 'row-1')));
  const shown = new Set<number | undefined>();
  await waitFor(() => {
    shown.add(result.current.rows?.length);
    expect(result.current.isStillReading).toBe(false);
  }, { timeout: 4_000 });
  expect(shown).toEqual(new Set([2]));
});

it('keeps what it shows when a later read runs out of time sooner', async () => {
  let asked = 0;
  invoke.mockImplementation(invokeOf({
    tickets_search: () => {
      asked += 1;
      const rows = asked === 2 ? found('first') : found('first', 'second');
      return { kind: 'read', rows, hasMore: false, isStillReading: asked < 3 };
    },
  }));
  const { result } = renderHook(() => useTicketSearch('/repo', 'menu', null));
  await waitFor(() => expect(result.current.rows).toEqual(found('first', 'second')));
  const shown = new Set<number | undefined>();
  await waitFor(() => {
    shown.add(result.current.rows?.length);
    expect(result.current.isStillReading).toBe(false);
  }, { timeout: 4_000 });
  expect(shown).toEqual(new Set([2]));
  expect(asked).toBe(3);
});

it('keeps what it found beside a failure', async () => {
  invoke.mockRejectedValue({ code: 'worker-failed', class: 'outside', retry: { kind: 'never' } });
  const { result } = renderHook(() => useTicketSearch('/repo', 'menu', null));
  await waitFor(() => expect(result.current).toMatchObject({ rows: null, hasFailed: true }));
});

it('asks with the map, and anew once the map has another revision', async () => {
  const revisions: unknown[] = [];
  invoke.mockImplementation(invokeOf({
    tickets_search: ({ map }) => {
      revisions.push(map?.revision);
      return { kind: 'read', rows: found(`r-${map?.revision}`), hasMore: false, isStillReading: false };
    },
  }));
  const { result, rerender } = renderHook(({ revision }) => useTicketSearch('/repo', 'menu', { openId: 1, revision, look: 0 }), { initialProps: { revision: 1 } });
  await waitFor(() => expect(result.current.rows).toEqual(found('r-1')));
  rerender({ revision: 1 });
  rerender({ revision: 2 });
  await waitFor(() => expect(result.current.rows).toEqual(found('r-2')));
  expect(revisions).toEqual([1, 2]);
});

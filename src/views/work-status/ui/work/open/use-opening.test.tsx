import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import { monitorOf } from '@/widgets/work-monitor/model/monitor.fixture';

import { workDesk } from '../desk';
import { type OpeningParts, useOpening } from './use-opening';

vi.mock('../start/use-ticket-to-start', () => ({ useTicketToStart: () => undefined }));

const SESSION = { key: 'agent:501', name: 'First use' };

/** Work with that session open, whose address still names it once the list does not. */
function partsOf(address: string | null, listed: string | null, select = vi.fn()): OpeningParts {
  const monitor = monitorOf({ address: { tab: 'sessions', session: address, task: null } });
  return {
    monitor: { ...monitor, go: { ...monitor.go, select } },
    state: workDesk.read(),
    rows: [],
    root: '/sample/repo',
    projects: null,
    open: { place: null, chosen: listed, elsewhere: null, task: null, selectedKey: listed, opened: () => undefined } as unknown as OpeningParts['open'],
    front: { box: { text: '' }, meant: null, tabOf: () => null } as unknown as OpeningParts['front'],
    isWhereArrived: false,
    onTerminal: () => undefined,
  };
}

let openTask: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  openTask = vi.spyOn(workDesk, 'openTask').mockImplementation(() => undefined);
});

it('opens the task a session went on in, also when the list let the session go before the press ended', async () => {
  const select = vi.fn();
  const { result, rerender } = renderHook(useOpening, { initialProps: partsOf(SESSION.key, SESSION.key, select) });
  const { wentOnIn } = result.current;
  rerender(partsOf(SESSION.key, null, select));
  await wentOnIn({ is: 'task', task: 'new-task' }, SESSION);
  expect(openTask).toHaveBeenCalledExactlyOnceWith('new-task');
  expect(select, 'the address lets the session go').toHaveBeenCalledExactlyOnceWith(null);
});

it('moves nothing once the person opened something else', async () => {
  const { result, rerender } = renderHook(useOpening, { initialProps: partsOf(SESSION.key, SESSION.key) });
  const { wentOnIn } = result.current;
  rerender(partsOf(null, null));
  await wentOnIn({ is: 'task', task: 'new-task' }, SESSION);
  expect(openTask).not.toHaveBeenCalled();
});

it('lets go of a session the list no longer has as another task opens', () => {
  const select = vi.fn();
  const { result } = renderHook(useOpening, { initialProps: partsOf(SESSION.key, null, select) });
  result.current.openTaskById('another');
  expect(select).toHaveBeenCalledExactlyOnceWith(null);
});

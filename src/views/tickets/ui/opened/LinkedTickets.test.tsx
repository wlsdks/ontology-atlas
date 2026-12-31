import { act, fireEvent, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import type { LinkedTicket, OpenedTicket, TicketLinksOutput } from '@/shared/contract/tickets';
import { ticketsSearch } from '@/shared/lib/navigation/screen-searches';
import { renderScreenInRouter } from '@/tests/helpers/app-router';
import { invokeOf } from '@/tests/helpers/fake-operations';
import { waitFor } from '@/tests/helpers/wait-for';

import { openedOf, rowOf } from '../../model/ticket.fixture';
import { LinkedTickets } from './LinkedTickets';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', async (original) => ({ ...(await original<object>()), invoke, isTauri: () => true }));

const now = { ticket: openedOf(), asked: 0, answer: (): Promise<TicketLinksOutput> => Promise.reject(new Error('not asked')) };
beforeEach(() => {
  now.asked = 0;
  invoke.mockImplementation(invokeOf({
    ticket_links: () => {
      now.asked += 1;
      return now.answer();
    },
  }));
});

const linked = (number: string, patch: Partial<LinkedTicket> = {}): LinkedTicket => ({ number, read: { kind: 'ticket', row: rowOf(number) }, left: [], tookUp: [], ...patch });
const read = (...tickets: LinkedTicket[]): TicketLinksOutput => ({ kind: 'read', tickets, notLinked: [], goesOn: false });
const madeOf = (...numbers: string[]): OpenedTicket => openedOf({ row: rowOf('T-50'), from: numbers.map((ticket) => ({ ticket, line: 'L1', text: `left by ${ticket}` })) });
const linesOf = (number: string) => document.querySelector(`[data-linked="${number}"]`)?.textContent;

async function show(ticket: OpenedTicket, address = '/en/tickets/') {
  now.ticket = ticket;
  window.history.replaceState({}, '', address);
  return renderScreenInRouter(() => (
    <IntlProvider locale="en" messages={en} timeZone="UTC"><LinkedTickets ticket={now.ticket} root="/shop" /></IntlProvider>
  ), { validateSearch: ticketsSearch });
}

it('asks nothing of a ticket without a link, and shows no heading', async () => {
  await show(openedOf());
  expect(now.asked).toBe(0);
  expect(screen.queryByRole('heading')).toBeNull();
});

it('shows the lines the ticket was made of before the answer, and with each read of the ticket asks again', async () => {
  let answer: (value: TicketLinksOutput) => void = () => {};
  now.answer = () => new Promise((resolve) => { answer = resolve; });
  const { rerender } = await show(madeOf('T-9'));
  expect(linesOf('T-9')).toBe('T-9Left over: “left by T-9”');
  await act(async () => answer(read(linked('T-9', { left: ['left by T-9'] }), linked('T-50'), linked('T-60', { read: null, tookUp: [{ from: 'T-50', text: 'one more' }] }), linked('T-61', { tookUp: [{ from: 'T-60', text: 'the last' }] }))));
  expect(linesOf('T-9')).toBe('T-9Work of T-9WorkingLeft over: “left by T-9”');
  expect(linesOf('T-60')).toBe('T-60DeletedTook up: “one more”');
  expect(linesOf('T-61')).toContain('Took up from T-60: “the last”');

  now.answer = () => Promise.resolve({ kind: 'unread', why: 'unreadable' });
  now.ticket = madeOf('T-9');
  await act(async () => rerender());
  expect(now.asked).toBe(2);
  expect(linesOf('T-9'), 'a read that fails takes nothing away').toContain('Work of T-9');
});

it('opens a linked ticket as a step of its own, back to the one it was pressed in', async () => {
  now.answer = () => Promise.resolve(read(linked('T-9'), linked('T-50')));
  const { router } = await show(madeOf('T-9'));
  const ticketAt = () => router.state.location.search;
  fireEvent.click(await screen.findByRole('button', { name: /T-9/ }));
  await waitFor(() => expect(ticketAt()).toEqual({ ticket: 'T-9' }));
  await act(async () => router.history.back());
  await waitFor(() => expect(ticketAt()).toEqual({ ticket: 'T-50' }));
});

it('holds back all but the nearest three on a side', async () => {
  now.answer = () => Promise.resolve(read(...[1, 2, 3, 4, 5].map((at) => linked(`T-${at}`)), linked('T-50')));
  await show(madeOf('T-1', 'T-2', 'T-3', 'T-4', 'T-5'));
  const shown = () => [...document.querySelectorAll('[data-linked]')].map((row) => row.getAttribute('data-linked'));
  expect(shown()).toEqual(['T-3', 'T-4', 'T-5', 'T-50']);
  fireEvent.click(screen.getByRole('button', { name: 'Show 2 earlier tickets' }));
  expect(shown()).toEqual(['T-1', 'T-2', 'T-3', 'T-4', 'T-5', 'T-50']);
});

it('presses nothing onto the screen the person has gone on to', async () => {
  now.answer = () => Promise.resolve(read(linked('T-9'), linked('T-50')));
  const { router } = await show(madeOf('T-9'));
  const press = await screen.findByRole('button', { name: /T-9/ });
  await act(async () => {
    const left = router.navigate({ href: '/en/library/' });
    fireEvent.click(press);
    await left;
  });
  await act(async () => router.load());
  expect(router.latestLocation.href).toBe('/en/library/');
});

it('says of a ticket it did not come to that it was not read, and that there may be more', async () => {
  now.answer = () => Promise.resolve({ ...read(linked('T-9'), linked('T-50')), goesOn: true });
  await show(madeOf('T-8', 'T-9'));
  await screen.findByText('Work of T-9');
  expect(linesOf('T-8')).toBe('T-8Cannot be readLeft over: “left by T-8”');
  expect(screen.getByTestId('ticket-linked-goes-on').textContent).toBe('More tickets may be linked than are listed here.');
});

it.each([['refuses', () => Promise.reject(new Error('gone'))], ['answers that it could not read', () => Promise.resolve({ kind: 'unread' as const, why: 'unreadable' as const })]])('says the same where the first read %s, until one is answered', async (_, answer) => {
  now.answer = answer;
  const { rerender } = await show(madeOf('T-9'));
  await waitFor(() => expect(linesOf('T-9')).toBe('T-9Cannot be readLeft over: “left by T-9”'));
  expect(screen.getByTestId('ticket-linked-goes-on')).toBeDefined();
  now.answer = () => Promise.resolve(read(linked('T-9'), linked('T-50')));
  now.ticket = madeOf('T-9');
  await act(async () => rerender());
  await waitFor(() => expect(linesOf('T-9')).toBe('T-9Work of T-9Working'));
  expect(screen.queryByTestId('ticket-linked-goes-on')).toBeNull();
});

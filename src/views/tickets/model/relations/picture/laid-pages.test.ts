import { describe, expect, it } from 'vitest';

import type { Rewrite, TicketInTime } from '@/shared/contract/tickets';
import type { OverTimeTold, PageOfTickets } from '@/shared/lib/tickets/use-tickets-over-time';

import { laidPages } from './laid-pages';

const NOON = Date.parse('2026-12-31T12:00:00.000Z');
const ticket = (number: number, patch: Partial<TicketInTime> = {}): TicketInTime => ({ number: `T-${number}`, title: 'Keep the cart', state: 'merged', agent: null, beganAt: '2026-12-31T08:00:00.000Z', endedAt: '2026-12-31T09:00:00.000Z', waitingSinceAt: null, left: 0, leftForPerson: 0, lines: { kind: 'read', added: 90 }, ...patch });
const page = (tickets: TicketInTime[], patch: Partial<OverTimeTold> = {}, toldAtMs = NOON): PageOfTickets => ({ untilAt: null, toldAtMs, told: { kind: 'told', tickets, rewrites: [], others: [], hasOlder: false, reading: 0, days: [], forPerson: { count: 0, lines: [] }, isStillReading: false, isGitUnread: false, laterNotAsked: 0, ...patch } });
const LINE: Rewrite = { later: 'T-2', earlier: 'T-1', lines: 20, isDrawn: true };
const numbers = (pages: ReturnType<typeof laidPages>) => pages.map(({ tickets }) => tickets.map(({ number }) => number).join());

describe('the pages that are laid out', () => {
  it('stand while the person looks, also as a ticket comes, closes or is merged', () => {
    const first = laidPages([], [page([ticket(1, { endedAt: null, state: 'working' })])], NOON);
    expect(laidPages(first, [page([ticket(2), ticket(1)], {}, NOON + 1)], NOON)).toBe(first);
  });

  it('are made anew at the next visit, where they would be another picture', () => {
    const first = laidPages([], [page([ticket(1)])], NOON);
    const later = NOON + 1_000;
    expect(numbers(laidPages(first, [page([ticket(1)])], later))).toEqual(['T-1']);
    const arrived = laidPages([], [page([ticket(1)])], later);
    expect(numbers(laidPages(arrived, [page([ticket(2), ticket(1)], {}, later + 1)], later))).toEqual(['T-2,T-1']);
  });

  it('take the first ticket into an empty picture', () => {
    const empty = laidPages([], [page([])], NOON);
    expect(numbers(laidPages(empty, [page([ticket(1)], {}, NOON + 1)], NOON))).toEqual(['T-1']);
  });

  it('take their lines once Git has told of all of them, and not one by one', () => {
    const tickets = [ticket(2), ticket(1)];
    const first = laidPages([], [page(tickets, { reading: 2 })], NOON);
    const some = laidPages(first, [page(tickets, { reading: 1, rewrites: [LINE] }, NOON + 1)], NOON);
    expect(some).toBe(first);
    expect(laidPages(some, [page(tickets, { rewrites: [LINE] }, NOON + 2)], NOON)[0]!.rewrites).toEqual([LINE]);
  });

  it('take their lines in the same visit after Git could not be asked', () => {
    const tickets = [ticket(2), ticket(1)];
    const first = laidPages([], [page(tickets, { isGitUnread: true })], NOON);
    expect(laidPages(first, [page(tickets, { rewrites: [LINE] }, NOON + 1)], NOON)[0]!.rewrites).toEqual([LINE]);
  });

  it('have a ticket once that two of them tell, and end one that goes on at the time they begin', () => {
    const pages = laidPages([], [page([ticket(3, { endedAt: null, state: 'working' }), ticket(2)]), page([ticket(2), ticket(1)])], NOON);
    expect(numbers(pages)).toEqual(['T-3,T-2', 'T-1']);
    expect(pages[0]!.tickets[0]).toMatchObject({ endedMs: NOON, isOpen: true });
  });
});

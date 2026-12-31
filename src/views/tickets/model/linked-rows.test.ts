import { expect, it } from 'vitest';

import type { LeftInTicket, LinkedTicket } from '@/shared/contract/tickets';

import { linkedRows } from './linked-rows';
import { openedOf, rowOf } from './ticket.fixture';

const takenBy = (ticket: string, text: string): LeftInTicket => ({ line: 'L1', heading: 'left-out', by: null, about: '', text, settledBy: null, settled: { kind: 'by-ticket', settledAt: '', ticket }, alsoLeftBy: 0 });
const told = (number: string, patch: Partial<LinkedTicket> = {}): LinkedTicket => ({ number, read: { kind: 'ticket', row: rowOf(number) }, left: [], tookUp: [], ...patch });
const from = (ticket: string, text: string | null, line = 'L1') => ({ ticket, line, text });

it('names what the ticket says itself until the links are read, by number and not by letter', () => {
  const ticket = openedOf({ row: rowOf('T-50'), from: [from('T-9', 'one'), from('T-10', null), from('T-9', 'two', 'L2')], left: [takenBy('T-100', 'three'), takenBy('T-60', 'four')] });
  expect(linkedRows(ticket, null)).toEqual({
    before: [{ number: 'T-9', left: ['one', 'two'], tookUp: [] }, { number: 'T-10', left: [], tookUp: [] }],
    after: [{ number: 'T-60', left: [], tookUp: [{ from: 'T-50', text: 'four' }] }, { number: 'T-100', left: [], tookUp: [{ from: 'T-50', text: 'three' }] }],
  });
});

it('keeps a line of its own past the ones that were read', () => {
  const ticket = openedOf({ row: rowOf('T-50'), from: [from('T-9', 'one'), from('T-10', 'two')] });
  const { before, after } = linkedRows(ticket, { kind: 'read', goesOn: true, notLinked: [], tickets: [told('T-10', { left: ['two'] }), told('T-50')] });
  expect(before).toEqual([{ number: 'T-9', left: ['one'], tookUp: [] }, told('T-10', { left: ['two'] })]);
  expect(after).toEqual([]);
});

it('drops what it names itself once the links say that the line was taken back', () => {
  const ticket = openedOf({ row: rowOf('T-50'), from: [from('T-9', 'one'), from('T-10', 'two')] });
  const { before } = linkedRows(ticket, { kind: 'read', goesOn: false, notLinked: ['T-9'], tickets: [told('T-10', { left: ['two'] }), told('T-50')] });
  expect(before.map(({ number }) => number)).toEqual(['T-10']);
});

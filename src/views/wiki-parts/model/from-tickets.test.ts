import { describe, expect, it } from 'vitest';

import type { OpenedTicket, RowRead, TicketPlace, TicketRow } from '@/shared/contract/tickets';

import { linesOfTicket, ticketsAbout } from './from-tickets';

const ticket = (number: string, lastWordAt: string, places: TicketPlace[]): RowRead => ({ kind: 'ticket', row: { number, lastWordAt, places } as TicketRow });
const pay: TicketPlace = { kind: 'concept', concept: 'capabilities/pay' };

describe('what tickets left about a part', () => {
  it('takes the newest three of those written to change it', () => {
    const rows = ['1', '4', '2', '3'].map((day) => ticket(`T-${day}`, `2026-12-0${day}T00:00:00.000Z`, [pay]));
    rows.push(ticket('T-9', '2026-12-09T00:00:00.000Z', [{ kind: 'concept', concept: 'capabilities/door' }]), { kind: 'damaged', number: 'T-8' });
    expect(ticketsAbout({ kind: 'concept', slug: 'capabilities/pay' }, rows)).toEqual(['T-4', 'T-3', 'T-2']);
  });

  it('knows a file of a folder, and no neighbour whose name begins the same', () => {
    const rows = [ticket('T-1', '2026-12-01T00:00:00.000Z', [{ kind: 'path', path: 'src/pay/till.ts' }]), ticket('T-2', '2026-12-02T00:00:00.000Z', [{ kind: 'path', path: 'src/payment' }])];
    expect(ticketsAbout({ kind: 'folder', path: 'src/pay' }, rows)).toEqual(['T-1']);
  });

  it('leaves out what was settled since', () => {
    const left = (text: string, settled: object | null) => ({ text, settled }) as OpenedTicket['left'][number];
    const lines = linesOfTicket({ row: { number: 'T-1' } as TicketRow, decided: [{ by: null, text: 'Pay in cash.' }], found: [], left: [left('Cards', null), left('Coins', { kind: 'not-needed' })] });
    expect(lines.map(({ kind, text }) => `${kind} ${text}`)).toEqual(['decided Pay in cash.', 'left Cards']);
  });
});

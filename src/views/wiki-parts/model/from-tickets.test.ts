import { describe, expect, it } from 'vitest';

import type { OpenedTicket, RowRead, TicketRow } from '@/shared/contract/tickets';

import { linesOfTicket, newestOf } from './from-tickets';

const ticket = (number: string, lastWordAt: string): RowRead => ({ kind: 'ticket', row: { number, lastWordAt } as TicketRow });

describe('what tickets left about a part', () => {
  it('takes the three with the newest words', () => {
    const rows = ['1', '4', '2', '3'].map((day) => ticket(`T-${day}`, `2026-12-0${day}T00:00:00.000Z`));
    rows.push({ kind: 'damaged', number: 'T-8' });
    expect(newestOf(rows)).toEqual(['T-4', 'T-3', 'T-2']);
  });

  it('leaves out what was settled since', () => {
    const left = (text: string, settled: object | null) => ({ text, settled }) as OpenedTicket['left'][number];
    const lines = linesOfTicket({ row: { number: 'T-1' } as TicketRow, decided: [{ by: null, text: 'Pay in cash.' }], found: [], left: [left('Cards', null), left('Coins', { kind: 'not-needed' })] });
    expect(lines.map(({ kind, text }) => `${kind} ${text}`)).toEqual(['decided Pay in cash.', 'left Cards']);
  });
});

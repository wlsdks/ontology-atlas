import type { LinkedTicket, OpenedTicket } from '@/shared/contract/tickets';
import type { TicketLinks } from '@/shared/lib/tickets/use-linked-tickets';

/** A ticket of the line of work. Without `read` only its number is known: the opened ticket names it. */
export type LinkedRow = Omit<LinkedTicket, 'read'> & Partial<Pick<LinkedTicket, 'read'>>;

export interface LinkedRows {
  before: LinkedRow[];
  after: LinkedRow[];
}

const orderOf = (number: string) => Number(number.slice(number.indexOf('-') + 1));

/** What `ticket` says itself of those next to it. */
function named({ row, from, left }: OpenedTicket): Map<string, LinkedRow> {
  const rows = new Map<string, LinkedRow>();
  const rowOf = (number: string) => {
    const known = rows.get(number) ?? { number, left: [], tookUp: [] };
    rows.set(number, known);
    return known;
  };
  for (const { ticket, text } of from) {
    const before = rowOf(ticket);
    if (text !== null) before.left.push(text);
  }
  for (const { settled, text } of left) if (settled?.kind === 'by-ticket') rowOf(settled.ticket).tookUp.push({ from: row.number, text });
  return rows;
}

/**
 * The tickets on both sides of `ticket`, the lowest number first. What it names itself stands there before `links`
 * are read, and also where those stopped before they came to it. One they came to and found not linked goes.
 */
export function linkedRows(ticket: OpenedTicket, links: TicketLinks | 'unread' | null): LinkedRows {
  const rows = named(ticket);
  if (links !== null && links !== 'unread') {
    for (const linked of links.tickets) rows.set(linked.number, linked);
    for (const number of links.notLinked) rows.delete(number);
  }
  rows.delete(ticket.row.number);
  const own = orderOf(ticket.row.number);
  const all = [...rows.values()].sort((one, other) => orderOf(one.number) - orderOf(other.number));
  return { before: all.filter(({ number }) => orderOf(number) < own), after: all.filter(({ number }) => orderOf(number) > own) };
}

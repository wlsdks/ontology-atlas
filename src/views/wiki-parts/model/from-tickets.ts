import type { AskedMap, OpenedTicket, RowRead, TicketPlace, TicketRow } from '@/shared/contract/tickets';
import type { WikiPlace } from '@/shared/contract/wiki';
import { useLiveFact } from '@/shared/lib/live-fact/use-live-fact';
import { readTicket } from '@/shared/lib/tickets/tauri-tickets';
import { useTickets } from '@/shared/lib/tickets/use-tickets';

import { keyOfPlace } from './parts';

export interface TicketLine {
  kind: 'decided' | 'found' | 'left';
  text: string;
  ticket: string;
}

/** Tickets read for one part, the newest first, and lines shown of them all. */
const MOST_TICKETS = 3;
const MOST_LINES = 6;
const EVERY_MS = 10_000;

const isIn = (part: WikiPlace) => (place: TicketPlace) =>
  part.kind === 'concept' ? place.kind === 'concept' && place.concept === part.slug : place.kind === 'path' && (place.path === part.path || place.path.startsWith(`${part.path}/`));

/** The numbers of the newest tickets that were written to change `part`. */
export function ticketsAbout(part: WikiPlace, reads: readonly RowRead[]): string[] {
  const rows = reads.flatMap((read): TicketRow[] => (read.kind === 'ticket' ? [read.row] : []));
  const about = rows.filter(({ places }) => places.some(isIn(part)));
  return about.sort((one, other) => Date.parse(other.lastWordAt) - Date.parse(one.lastWordAt)).slice(0, MOST_TICKETS).map(({ number }) => number);
}

/** What a ticket keeps for the next one who comes here: what was decided, what was found, and what is still left. */
export function linesOfTicket({ row, decided, found, left }: Pick<OpenedTicket, 'row' | 'decided' | 'found' | 'left'>): TicketLine[] {
  const line = (kind: TicketLine['kind']) => ({ text }: { text: string }): TicketLine => ({ kind, text, ticket: row.number });
  return [...decided.map(line('decided')), ...found.map(line('found')), ...left.filter(({ settled }) => settled === null).map(line('left'))];
}

const NONE: TicketLine[] = [];

/** The lines tickets left about `part`; none while they are read, and none where there are no tickets. */
export function useTicketLines(repositoryPath: string, map: AskedMap | null, part: WikiPlace): readonly TicketLine[] {
  const { value: list } = useTickets(repositoryPath, map);
  const numbers = list?.kind === 'read' ? ticketsAbout(part, list.rows) : [];
  const name = JSON.stringify(['tickets about', keyOfPlace(part), numbers]);
  const { value = NONE } = useLiveFact(numbers.length === 0 ? null : { name, repository: repositoryPath, everyMs: EVERY_MS }, async () => {
    const replies = await Promise.all(numbers.map((number) => readTicket(repositoryPath, number, map)));
    const tickets = replies.flatMap((reply) => (reply.kind === 'ok' && reply.value.kind === 'open' ? [reply.value.ticket] : []));
    return tickets.flatMap(linesOfTicket).slice(0, MOST_LINES);
  });
  return value;
}

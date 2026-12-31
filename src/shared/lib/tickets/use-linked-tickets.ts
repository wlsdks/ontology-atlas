import { useEffect, useState } from 'react';

import type { OpenedTicket, TicketLinksOutput } from '@/shared/contract/tickets';

import { createLastInTurn } from './last-in-turn';
import { readTicketLinks } from './tauri-tickets';

export type TicketLinks = Extract<TicketLinksOutput, { kind: 'read' }>;

const isLinked = ({ from, left }: OpenedTicket) => from.length > 0 || left.some(({ settled }) => settled?.kind === 'by-ticket');

/**
 * The tickets `ticket` is linked with; `null` until that is answered, and `unread` where the answer failed. It is
 * asked for only where the ticket has a link, and again with every read of the ticket. A read that fails keeps
 * what stands.
 */
export function useLinkedTickets(repositoryPath: string, ticket: OpenedTicket): TicketLinks | 'unread' | null {
  const { number } = ticket.row;
  const [last, setLast] = useState<{ number: string; links: TicketLinks | 'unread' } | null>(null);
  const [inTurn] = useState(createLastInTurn);
  const asked = isLinked(ticket) ? ticket : null;
  useEffect(() => {
    if (asked === null) return;
    const { number: of } = asked.row;
    const fail = () => setLast((before) => (before?.number === of ? before : { number: of, links: 'unread' }));
    // A read that takes longer than the next one of the ticket still tells, so none is called off.
    void inTurn(() => readTicketLinks(repositoryPath, of)).then(
      (reply) => {
        if (reply.kind === 'ok' && reply.value.kind === 'read') setLast({ number: of, links: reply.value });
        else fail();
      },
      fail,
    );
  }, [asked, repositoryPath, inTurn]);
  return asked !== null && last?.number === number ? last.links : null;
}

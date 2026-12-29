import type { TicketRow } from '@/shared/contract/tickets';

import { endedUnmergedAt, isWorkedOn } from './ticket-groups';

/** The one word a ticket's state is told with. Nobody types it: it follows from Git, from what runs and from the agent's last word. */
export type TicketStanding = 'not-begun' | 'works' | 'waits' | 'rests' | 'done' | 'merged' | 'gone' | 'not-known';

/** `done`: its agent said that the work is over, and main does not have it. */
export function standingOf(row: TicketRow): TicketStanding {
  switch (row.state) {
    case 'merged':
    case 'gone':
    case 'not-known':
      return row.state;
    case 'not-taken':
      return 'not-begun';
    case 'waits-for-you':
      return 'waits';
    default:
      return endedUnmergedAt(row) !== null ? 'done' : isWorkedOn(row) ? 'works' : row.state === 'not-begun' ? 'not-begun' : 'rests';
  }
}

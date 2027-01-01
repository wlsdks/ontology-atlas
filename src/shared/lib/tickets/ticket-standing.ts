import type { TicketRow } from '@/shared/contract/tickets';

export const GROUP_OF = {
  'waits-for-you': 'open',
  working: 'open',
  'not-begun': 'open',
  'at-rest': 'open',
  'not-taken': 'not-taken',
  merged: 'merged',
  gone: 'not-known',
  'not-known': 'not-known',
} as const satisfies Record<TicketRow['state'], string>;

/** The one word a ticket's state is told with. Nobody types it: it follows from Git, from what runs and from the agent's last word. */
export type TicketStanding = 'not-begun' | 'works' | 'waits' | 'rests' | 'done' | 'merged' | 'gone' | 'not-known';

/** `rests`: its agent ended and it is not closed, which nobody can tell of one that says nothing of itself. `not-begun`: nobody has taken it. `done`: its agent said that the work is over, and main does not have it. */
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
      if (endedUnmergedAt(row) !== null) return 'done';
      if (isWorkedOn(row)) return 'works';
      return row.agentNow === 'not-known' ? 'not-known' : 'rests';
  }
}

/** When its agent closed it, of work that main does not have yet; its program may stay open there for days. */
export const endedUnmergedAt = ({ state, report }: TicketRow): string | null => (report.kind === 'closed' && GROUP_OF[state] === 'open' ? report.closedAt : null);

/** Somebody is at it now. One nobody began is worked on only while its agent works, and one its agent closed is not. */
export const isWorkedOn = (row: TicketRow): boolean => row.state !== 'waits-for-you' && endedUnmergedAt(row) === null && (row.state === 'working' || row.agentNow === 'works');

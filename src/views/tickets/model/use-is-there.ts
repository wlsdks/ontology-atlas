import type { TicketsListOutput } from '@/shared/contract/tickets';
import { useOpenTicket } from '@/shared/lib/tickets/use-tickets';

import { numberOfRead } from './ticket-groups';

export type TicketsRead = Extract<TicketsListOutput, { kind: 'read' }>;

/** Whether ticket `number` can be opened. Only one the list may leave out is asked for by itself, and until that answers nothing says it is there. */
export function useIsThere(root: string, number: string | null, list: TicketsRead): boolean {
  const isListed = list.rows.some((read) => numberOfRead(read) === number);
  const mayBeLeftOut = list.older > 0 || list.isStillReading;
  const { value } = useOpenTicket(root, !isListed && mayBeLeftOut ? number : null, null);
  return isListed || (value !== undefined && value.kind !== 'gone' && value.kind !== 'unread');
}

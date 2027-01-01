import { useCallback, useEffect, useRef } from 'react';

import type { TicketsOfDay, TicketOpenOutput } from '@/shared/contract/tickets';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { forgetKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';

const endOfDay = (moment: string): string => {
  const day = new Date(moment);
  day.setHours(23, 59, 59, 999);
  return day.toISOString();
};

export const pictureScrollKey = (root: string, untilAt: string | null) => `tickets:picture:${root}:${untilAt ?? 'now'}`;

/** Where the picture begins: now, or the end of a day that was chosen. */
export function useTimeWindow(root: string) {
  const [untilAt, setUntilAt] = useArrivalMemory<string | null>(`tickets:picture-until:${root}`, null);
  const moveTo = useCallback((next: string | null) => {
    // The day was named, so the place the picture was last left at is not it.
    forgetKeptScroll(pictureScrollKey(root, next));
    setUntilAt(next);
  }, [root, setUntilAt]);
  return { untilAt, moveTo, /** To where that picture was left. */ moveBack: setUntilAt };
}

/** A way down to an older ticket, page by page. */
export interface WayDown {
  /** As many pages as were read since it began. */
  pagesRead: number;
  /** Where what was read ends. */
  oldestEndedAt: string | null;
  days: readonly TicketsOfDay[];
  hasOlder: boolean;
  readOlder: () => void;
}

const MOST_PAGES_DOWN = 2;
const TICKETS_A_PAGE = 300;

/** Whether a ticket that ended then comes within two pages, as far as the days tell. */
function isNearDown(endedAt: string, { pagesRead, oldestEndedAt, days, hasOlder }: WayDown): boolean {
  if (!hasOlder || pagesRead >= MOST_PAGES_DOWN || oldestEndedAt === null || Date.parse(endedAt) > Date.parse(oldestEndedAt)) return false;
  const between = days.filter(({ startsAt }) => endOfDay(startsAt) >= endOfDay(endedAt) && endOfDay(startsAt) < endOfDay(oldestEndedAt));
  return between.reduce((sum, { tickets }) => sum + tickets, 0) <= (MOST_PAGES_DOWN - pagesRead) * TICKETS_A_PAGE;
}

/** Brings a ticket that is opened and is not in the picture there, once it is known when it ended: by the older pages where there is a `way` down to it, else by moving the picture to its time. */
export function useMoveToTicket(missing: string | null, opened: TicketOpenOutput | undefined, untilAt: string | null, moveTo: (untilAt: string | null) => void, way: WayDown | null): void {
  const moved = useRef<{ number: string; to: string | null } | null>(null);
  const row = missing !== null && opened?.kind === 'open' && opened.ticket.row.number === missing ? opened.ticket.row : null;
  const endedAt = row && ((row.report.kind === 'closed' ? row.report.closedAt : null) ?? row.landedAt);
  useEffect(() => {
    if (row === null || missing === null) return;
    if (way !== null && endedAt !== null && isNearDown(endedAt, way)) return way.readOlder();
    // With the rest of its day, or from itself on where that day has more tickets than come at once.
    const to = endedAt === null ? null : moved.current?.number === missing ? endedAt : endOfDay(endedAt);
    if (to === untilAt || (moved.current?.number === missing && moved.current.to === to)) return;
    moved.current = { number: missing, to };
    moveTo(to);
  }, [row, missing, endedAt, untilAt, moveTo, way]);
}

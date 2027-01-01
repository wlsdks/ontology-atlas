import { useCallback, useEffect, useRef } from 'react';

import type { TicketOpenOutput } from '@/shared/contract/tickets';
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
  return { untilAt, moveTo };
}

/** Moves the picture to the time of a ticket that is opened and is not in it, once it is known when that ended. */
export function useMoveToTicket(missing: string | null, opened: TicketOpenOutput | undefined, untilAt: string | null, moveTo: (untilAt: string | null) => void): void {
  const moved = useRef<{ number: string; to: string | null } | null>(null);
  const row = missing !== null && opened?.kind === 'open' && opened.ticket.row.number === missing ? opened.ticket.row : null;
  const endedAt = row && ((row.report.kind === 'closed' ? row.report.closedAt : null) ?? row.landedAt);
  useEffect(() => {
    if (row === null || missing === null) return;
    // With the rest of its day, or from itself on where that day has more tickets than come at once.
    const to = endedAt === null ? null : moved.current?.number === missing ? endedAt : endOfDay(endedAt);
    if (to === untilAt || (moved.current?.number === missing && moved.current.to === to)) return;
    moved.current = { number: missing, to };
    moveTo(to);
  }, [row, missing, endedAt, untilAt, moveTo]);
}

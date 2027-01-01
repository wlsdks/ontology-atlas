import { compareText } from '@/shared/lib/locale-text/text-order';

import { mostAtOnce, ranAtOnce, type Join, type PictureTicket } from './picture-ticket';
import { ALL_TITLED_PX, GUTTER_PX, SLIM_PITCH_PX, SOME_TITLED_PX } from './measures';

/** How many columns of titles stand side by side in `roomPx`, with the other tickets slim beside them. */
export function titledColumns(tickets: readonly PictureTicket[], roomPx: number): number {
  const most = mostAtOnce(tickets);
  if (most * (ALL_TITLED_PX + GUTTER_PX) <= roomPx) return most;
  let fitting = Math.max(1, mostAtOnce(tickets.filter(({ isOpen }) => isOpen)));
  for (let columns = fitting; columns <= most; columns += 1) {
    if (columns * (SOME_TITLED_PX + GUTTER_PX) + (most - columns) * SLIM_PITCH_PX <= roomPx) fitting = columns;
  }
  return fitting;
}

/**
 * Those that keep their title in `columns` columns beside the `standing` ones: the open first, then those most lines
 * join to others, then the newest. O(n²) in the tickets of one page, at most 300.
 */
export function titledTickets(tickets: readonly PictureTicket[], joins: readonly Join[], columns: number, standing: readonly PictureTicket[] = []): Set<PictureTicket> {
  const joined = new Map<PictureTicket, number>();
  for (const { later, earlier, lines } of joins) for (const end of [later, earlier]) joined.set(end, (joined.get(end) ?? 0) + lines);
  const kept = [...standing];
  const titled = new Set<PictureTicket>();
  const byWeight = tickets.toSorted((one, other) => Number(other.isOpen) - Number(one.isOpen) || (joined.get(other) ?? 0) - (joined.get(one) ?? 0) || other.beganMs - one.beganMs || compareText(one.number, other.number));
  for (const ticket of byWeight) {
    const beside = kept.filter((other) => ranAtOnce(other, ticket)).map(({ beganMs, endedMs }) => ({ beganMs: Math.max(beganMs, ticket.beganMs), endedMs: Math.min(endedMs, ticket.endedMs) }));
    if (mostAtOnce(beside) >= columns) continue;
    kept.push(ticket);
    titled.add(ticket);
  }
  return titled;
}

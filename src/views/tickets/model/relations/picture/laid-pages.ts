import type { TicketInTime } from '@/shared/contract/tickets';
import { isSettled, type OverTimeTold, type PageOfTickets } from '@/shared/lib/tickets/use-tickets-over-time';

import type { PicturePage } from './layouts-of-pages';
import type { PictureTicket } from './picture-ticket';

/** A page as the picture shows it, which is as it was first told: what changes later is told in place. */
export interface LaidPage extends PicturePage {
  /** All its lines are in it. */
  isSettled: boolean;
  /** It stood here before this visit began. */
  isFromBefore: boolean;
  /** The same for two answers that give the same picture. */
  signature: string;
}

const OPEN_STATES: ReadonlySet<TicketInTime['state']> = new Set(['waits-for-you', 'working', 'not-begun', 'at-rest']);

/** Its state is said on it: it goes on, or waits to be merged. */
export const saysItsState = ({ endedAt, state }: TicketInTime): boolean => endedAt === null || OPEN_STATES.has(state);

const hasDrawn = ({ rewrites }: OverTimeTold) => rewrites.some(({ isDrawn }) => isDrawn);

/** Nothing can be said of lines yet: Git is asked, and has told of none. */
export const isFirstReading = (told: OverTimeTold): boolean => !isSettled(told) && !hasDrawn(told);

function laidPage({ told, toldAtMs, untilAt }: PageOfTickets, earlier: ReadonlySet<string>, visitMs: number): LaidPage {
  const tickets = told.tickets.filter(({ number }) => !earlier.has(number));
  const taken = tickets.filter(({ beganAt }) => beganAt !== null);
  const moments = taken.flatMap(({ beganAt, endedAt }) => [beganAt, endedAt]).filter((moment) => moment !== null).map((moment) => Date.parse(moment));
  const topMs = Math.max(untilAt === null ? toldAtMs : Date.parse(untilAt), ...moments.map((atMs) => atMs + 1));
  const drawn = told.rewrites.filter(({ isDrawn }) => isDrawn);
  return {
    topMs,
    tickets: taken.map((ticket): PictureTicket => {
      const beganMs = Date.parse(ticket.beganAt!);
      // One that was over as it began still has a place of its own.
      const endedMs = Math.max(beganMs + 1, ticket.endedAt === null ? topMs : Date.parse(ticket.endedAt));
      return { number: ticket.number, title: ticket.title, beganMs, endedMs, isOpen: saysItsState(ticket), hasTabs: ticket.leftForPerson > 0 };
    }),
    untaken: tickets.filter(({ beganAt }) => beganAt === null).map(({ number }) => number),
    rewrites: drawn,
    isSettled: isSettled(told),
    isFromBefore: toldAtMs < visitMs,
    signature: JSON.stringify([new Date(topMs).toDateString(), tickets.map(({ number, title, beganAt, endedAt, state, leftForPerson }) => [number, title, beganAt, endedAt, state === 'merged', leftForPerson > 0]), drawn.map(({ later, earlier, lines }) => [later, earlier, lines])]),
  };
}

/**
 * The pages to lay out. One stands as it was first laid out, so that nothing moves under the person, but for three
 * cases: it was empty, its lines have all come, or it is from an earlier visit and would be another picture now.
 */
export function laidPages(before: readonly LaidPage[], pages: readonly PageOfTickets[], visitMs: number): readonly LaidPage[] {
  const shown = new Set<string>();
  const laid = pages.map((page, at) => {
    const stands = before[at];
    const isKept = stands !== undefined && (stands.isSettled || !isSettled(page.told)) && !stands.isFromBefore && stands.tickets.length + stands.untaken.length > 0;
    const next = isKept ? stands : laidPage(page, shown, visitMs);
    const isSame = stands !== undefined && stands.signature === next.signature && stands.isSettled === next.isSettled;
    const result = !isSame ? next : stands.isFromBefore === next.isFromBefore ? stands : { ...stands, isFromBefore: next.isFromBefore };
    for (const { number } of result.tickets) shown.add(number);
    return result;
  });
  return laid.length === before.length && laid.every((page, at) => page === before[at]) ? before : laid;
}

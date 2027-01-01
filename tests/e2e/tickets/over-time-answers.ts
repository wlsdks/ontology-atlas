import type { LinesRead, OpenedTicket, PersonLine, TicketInTime, TicketsOverTimeInput, TicketsOverTimeOutput, TicketsUnread } from "../../../src/shared/contract/tickets";
import type { PlantedTickets } from "./ticket-fakes";

/** What the picture of Relations is told beside the tickets of the list. */
export interface PlantedOverTime {
  rewrites: { later: string; earlier: string; lines: number }[];
  /** What Git tells of the lines a ticket added, where not that it added 200. */
  lines?: Record<string, LinesRead>;
  /** Finished tickets beyond those of the list. */
  more?: TicketInTime[];
  /** Git is still asked, and has told of no line yet. */
  isReading?: boolean;
  unread?: TicketsUnread;
  /** Git could not be asked. */
  isGitUnread?: boolean;
  laterNotAsked?: number;
}

const ADDED = 200;
const NO_REWRITES: PlantedOverTime = { rewrites: [] };
const MOST_AT_ONCE = 300;
const MOST_LINES = 200;
const DAY_MS = 86_400_000;
const isPersonal = ({ settled, settledBy }: OpenedTicket["left"][number]) => settled === null && settledBy === "person";

function inTime({ list, opened, overTime = NO_REWRITES }: PlantedTickets): TicketInTime[] {
  const rows = list.kind === "read" ? list.rows.flatMap((read) => (read.kind === "ticket" ? [read.row] : [])) : [];
  const listed = rows.map((row): TicketInTime => {
    const read = opened[row.number];
    const left = read?.kind === "open" ? read.ticket.left : [];
    return {
      number: row.number, title: row.title, state: row.state, agent: row.agent, beganAt: row.beganAt, waitingSinceAt: row.waitingSinceAt,
      endedAt: (row.report.kind === "closed" ? row.report.closedAt : null) ?? row.landedAt ?? (row.state === "gone" ? row.lastWordAt : null),
      left: left.filter(({ settled }) => settled === null).length, leftForPerson: left.filter(isPersonal).length,
      lines: overTime.isReading || overTime.isGitUnread ? { kind: "reading" } : (overTime.lines?.[row.number] ?? (row.beganAt ? { kind: "read", added: ADDED } : { kind: "none" })),
    };
  });
  const rank = ({ beganAt, endedAt }: TicketInTime) => (beganAt === null ? 0 : endedAt === null ? 1 : 2);
  return [...listed, ...(overTime.more ?? [])].sort((one, other) => rank(one) - rank(other) || Date.parse(other.endedAt ?? "9999-01-01") - Date.parse(one.endedAt ?? "9999-01-01"));
}

/** What `tickets_over_time` answers over what is planted. */
export function answerOverTime(planted: PlantedTickets, nowMs: number, { untilAt = null, dayStarts }: TicketsOverTimeInput): TicketsOverTimeOutput {
  const { opened, overTime = NO_REWRITES } = planted;
  if (overTime.unread) return { kind: "unread", why: overTime.unread };
  const all = inTime(planted);
  const asked = all.filter(({ endedAt }) => untilAt === null || (endedAt !== null && endedAt <= untilAt));
  const tickets = asked.slice(0, MOST_AT_ONCE);
  const told = new Set(tickets.map(({ number }) => number));
  const byNumber = new Map(all.map((ticket) => [ticket.number, ticket]));
  const rewrites = (overTime.isReading || overTime.isGitUnread ? [] : overTime.rewrites).filter(({ later, earlier }) => told.has(later) || told.has(earlier)).map((each) => {
    const lines = byNumber.get(each.earlier)?.lines;
    return { ...each, isDrawn: each.lines >= 10 && (lines?.kind !== "read" || each.lines >= lines.added / 100) };
  });
  const others = new Set(rewrites.flatMap(({ later, earlier }) => [later, earlier]).filter((number) => !told.has(number)));
  const lines = all.flatMap(({ number, title, endedAt }): PersonLine[] => {
    const read = opened[number];
    if (read?.kind !== "open" || endedAt === null || Date.parse(endedAt) < nowMs - 30 * DAY_MS) return [];
    return read.ticket.left.filter(isPersonal).map(({ line, text }) => ({ ticket: number, title, line, text }));
  });
  return {
    kind: "told", tickets, rewrites, others: [...others].map((number) => ({ number, title: byNumber.get(number)?.title ?? "" })),
    hasOlder: asked.length > tickets.length, reading: overTime.isReading ? tickets.length : 0, isStillReading: false, isGitUnread: overTime.isGitUnread ?? false, laterNotAsked: overTime.laterNotAsked ?? 0,
    days: dayStarts.map((startsAt, at) => ({ startsAt, tickets: all.filter(({ beganAt }) => beganAt !== null && beganAt >= startsAt && (at === 0 || beganAt < dayStarts[at - 1]!)).length })),
    forPerson: { count: lines.length, lines: lines.slice(0, MOST_LINES) },
  };
}

/** `count` more finished tickets, one every `everyMinutes`, made up from their number: the same each time. */
export function olderTickets(nowMs: number, count: number, { everyMinutes = 9, from = 1_000 } = {}): TicketInTime[] {
  return Array.from({ length: count }, (_, at): TicketInTime => {
    const number = from + count - at;
    const endedMs = nowMs - (2_000 + at * everyMinutes) * 60_000;
    return { number: `T-${number}`, title: `Say step ${number} of the order in the words the buyer knows`, state: "merged", agent: "claude-code", endedAt: new Date(endedMs).toISOString(), beganAt: new Date(endedMs - (12 + ((number * 37) % 50)) * 60_000).toISOString(), waitingSinceAt: null, left: 0, leftForPerson: 0, lines: { kind: "read", added: 120 + ((number * 53) % 400) } };
  });
}

import type { CommitMade, OpenedTicket, TicketPlace } from '@/shared/contract/tickets';

import { resultOf } from './ticket-parts';

/** One thing that happened to a ticket. `by` is another agent than the ticket's own, where one did it; `met` counts the conditions whose check it told. */
export type TicketEvent =
  | { kind: 'written'; at: string }
  | { kind: 'began'; at: string; agent: string | null; branch: string | null; places: TicketPlace[] }
  | { kind: 'widened'; at: string; by: string | null; places: TicketPlace[]; why: string }
  | { kind: 'went-on'; at: string; branch: string; from: string | null }
  | { kind: 'found'; at: string; by: string | null; texts: string[] }
  | { kind: 'checked'; at: string; by: string | null; looks: { text: string; how: string | null }[] }
  | { kind: 'committed'; at: string; commits: CommitMade[] }
  | { kind: 'closed'; at: string; met: number; of: number; left: number }
  | { kind: 'merged'; at: string; commit: string | null };

/** The branch the work began on, also after it went on in another one. */
export const firstBranchOf = ({ row, wentOn }: Pick<OpenedTicket, 'row' | 'wentOn'>): string | null => (wentOn.length > 0 ? wentOn[0]!.from : row.branch);

const minuteOf = (at: string) => Math.floor(Date.parse(at) / 60_000);

/** Where two happened at one moment, the one a person expects first. */
const ORDER: readonly TicketEvent['kind'][] = ['written', 'began', 'widened', 'went-on', 'found', 'checked', 'committed', 'closed', 'merged'];

/**
 * All that is known to have happened to a ticket, the first thing first. Commits with nothing between them
 * stand together, the newest of them first, and so does what one agent found, or looked at, within a minute, in
 * the order it was written. O(events log events).
 */
export function ticketHistory(ticket: OpenedTicket): TicketEvent[] {
  const { row, writtenBy, mayChange, widened, wentOn, found, doneWhen, left, commits } = ticket;
  const closedAt = row.report.kind === 'closed' ? row.report.closedAt : null;
  const events: TicketEvent[] = [
    ...(writtenBy === 'agent' && row.beganAt ? [] : [{ kind: 'written' as const, at: row.writtenAt }]),
    ...(row.beganAt ? [{ kind: 'began' as const, at: row.beganAt, agent: row.agent, branch: firstBranchOf(ticket), places: mayChange }] : []),
    ...widened.map(({ widenedAt, by, places, why }) => ({ kind: 'widened' as const, at: widenedAt, by, places, why })),
    ...wentOn.map(({ wentOnAt, branch, from }) => ({ kind: 'went-on' as const, at: wentOnAt, branch, from })),
    ...found.flatMap(({ foundAt, by, text }) => (foundAt ? [{ kind: 'found' as const, at: foundAt, by, texts: [text] }] : [])),
    ...doneWhen.flatMap(({ text, how, by, checkedAt, earlier }) => {
      const looks = [...earlier, ...(checkedAt ? [{ lookedAt: checkedAt, how, by }] : [])];
      // What the close itself said is told with it.
      return looks.flatMap((look) => (look.lookedAt === closedAt ? [] : [{ kind: 'checked' as const, at: look.lookedAt, by: look.by, looks: [{ text, how: look.how }] }]));
    }),
    // Told the newest first, and two of one second must keep their order in the sort.
    ...commits.made.toReversed().map((commit) => ({ kind: 'committed' as const, at: commit.madeAt, commits: [commit] })),
    ...(closedAt ? [{ kind: 'closed' as const, at: closedAt, met: doneWhen.filter((condition) => resultOf(condition) === 'met').length, of: doneWhen.length, left: left.length }] : []),
    ...(row.landedAt ? [{ kind: 'merged' as const, at: row.landedAt, commit: commits.landed }] : []),
  ];
  events.sort((one, other) => Date.parse(one.at) - Date.parse(other.at) || ORDER.indexOf(one.kind) - ORDER.indexOf(other.kind));
  const joined: TicketEvent[] = [];
  for (const event of events) {
    const last = joined.at(-1);
    if (event.kind === 'committed' && last?.kind === 'committed') joined[joined.length - 1] = { ...event, commits: [...event.commits, ...last.commits] };
    else if (event.kind === 'found' && last?.kind === 'found' && last.by === event.by && minuteOf(last.at) === minuteOf(event.at)) joined[joined.length - 1] = { ...last, texts: [...last.texts, ...event.texts] };
    else if (event.kind === 'checked' && last?.kind === 'checked' && last.by === event.by && minuteOf(last.at) === minuteOf(event.at)) joined[joined.length - 1] = { ...last, looks: [...last.looks, ...event.looks] };
    else joined.push(event);
  }
  return joined;
}

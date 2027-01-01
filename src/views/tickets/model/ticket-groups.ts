import type { RowRead, TicketRow } from '@/shared/contract/tickets';

import { groupedBy } from '@/shared/lib/grouped-by';
import { GROUP_OF, isWorkedOn } from '@/shared/lib/tickets/ticket-standing';

/** The day something was merged on, by this computer's clock: `2026-12-28`. */
export type Day = string;

export type TicketGroup =
  | { kind: 'open' | 'not-taken' | 'merged-today' | 'merged-yesterday'; tickets: TicketRow[] }
  /** `day` is null where nobody can say when it was merged. */
  | { kind: 'merged-on'; day: Day | null; tickets: TicketRow[] }
  /** Work that is gone without having been seen in main, and tickets whose state cannot be told. */
  | { kind: 'not-known'; rows: RowRead[] }
  /** The same of older tickets, which stand last. */
  | { kind: 'not-known-older'; rows: RowRead[] };

const numberOf = (number: string) => Number(number.slice('T-'.length));
const newestFirst = (a: { number: string }, b: { number: string }) => numberOf(b.number) - numberOf(a.number);
const atMs = (moment: string | null, otherwise: number) => (moment === null ? otherwise : Date.parse(moment));

const lastMergedFirst = (a: TicketRow, b: TicketRow) => atMs(b.landedAt, -Infinity) - atMs(a.landedAt, -Infinity) || newestFirst(a, b);

/** Waits for the person, is worked on, or rests before its merge. */
const standing = (row: TicketRow): number => (row.state === 'waits-for-you' ? 0 : isWorkedOn(row) ? 1 : 2);

/** Who has waited longest first, then the newest that is worked on, then the last word of those at rest. */
function mostPressingFirst(a: TicketRow, b: TicketRow): number {
  const [left, right] = [standing(a), standing(b)];
  if (left !== right) return left - right;
  if (left === 0) return atMs(a.waitingSinceAt, Number.MAX_VALUE) - atMs(b.waitingSinceAt, Number.MAX_VALUE) || newestFirst(a, b);
  return left === 1 ? newestFirst(a, b) : Date.parse(b.lastWordAt) - Date.parse(a.lastWordAt) || newestFirst(a, b);
}

const twoDigits = (value: number) => String(value).padStart(2, '0');
const dayOf = (date: Date): Day => `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;

function mergedGroups(merged: TicketRow[], nowMs: number): TicketGroup[] {
  const now = new Date(nowMs);
  const today = dayOf(now);
  const yesterday = dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const byDay = groupedBy(merged.toSorted(lastMergedFirst), ({ landedAt }) => (landedAt === null ? null : dayOf(new Date(landedAt))));
  return [...byDay].map(([day, tickets]) => (day === today ? { kind: 'merged-today', tickets } : day === yesterday ? { kind: 'merged-yesterday', tickets } : { kind: 'merged-on', day, tickets }));
}

/**
 * The list's groups from what needs the person to what is long done; one that holds nothing is left out.
 * O(n log n) in the tickets.
 */
export function ticketGroups(rows: readonly RowRead[], nowMs: number): TicketGroup[] {
  const tickets = groupedBy(rows.flatMap((read) => (read.kind === 'ticket' ? [read.row] : [])), ({ state }) => GROUP_OF[state]);
  const of = (group: (typeof GROUP_OF)[TicketRow['state']]) => tickets.get(group) ?? [];
  const lost: RowRead[] = [...of('not-known').map((row) => ({ kind: 'ticket' as const, row })), ...rows.filter((read) => read.kind !== 'ticket')];
  const groups: TicketGroup[] = [
    { kind: 'open', tickets: of('open').toSorted(mostPressingFirst) },
    { kind: 'not-taken', tickets: of('not-taken').toSorted(newestFirst) },
    { kind: 'not-known', rows: lost.toSorted((a, b) => newestFirst({ number: numberOfRead(a) }, { number: numberOfRead(b) })) },
    ...mergedGroups(of('merged'), nowMs),
  ];
  return groups.filter((group) => readsOf(group).length > 0);
}

/** With the older tickets a person asked for: the merged ones go on the days of the list, and the rest stands last. */
export function withOlder(rows: readonly RowRead[], older: readonly RowRead[], nowMs: number): TicketGroup[] {
  const listed = new Set(rows.map(numberOfRead));
  const more = older.filter((read) => !listed.has(numberOfRead(read)));
  const isMerged = (read: RowRead) => read.kind === 'ticket' && GROUP_OF[read.row.state] === 'merged';
  const rest = more.filter((read) => !isMerged(read));
  return [...ticketGroups([...rows, ...more.filter(isMerged)], nowMs), ...(rest.length > 0 ? [{ kind: 'not-known-older' as const, rows: rest }] : [])];
}

export const readsOf = (group: TicketGroup): RowRead[] => ('rows' in group ? group.rows : group.tickets.map((row) => ({ kind: 'ticket', row })));

export const numberOfRead = (read: RowRead): string => (read.kind === 'ticket' ? read.row.number : read.number);

/** The ticket the page opens on by itself: the first the list shows, or none. */
export function firstTicketOf(groups: readonly TicketGroup[], besides: string | null = null): string | null {
  for (const read of groups.flatMap(readsOf)) if (numberOfRead(read) !== besides) return numberOfRead(read);
  return null;
}

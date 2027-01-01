import { describe, expect, it } from 'vitest';

import type { RowRead, TicketRow } from '@/shared/contract/tickets';

import { endedUnmergedAt, isWorkedOn } from '@/shared/lib/tickets/ticket-standing';
import { firstTicketOf, numberOfRead, readsOf, ticketGroups, withOlder, type TicketGroup } from './ticket-groups';
import { rowOf } from './ticket.fixture';

const NOW_MS = Date.UTC(2026, 11, 28, 15, 32);
const reads = (...rows: TicketRow[]): RowRead[] => rows.map((row) => ({ kind: 'ticket', row }));
const drawn = (groups: readonly TicketGroup[]) => groups.map((group) => `${group.kind}${'day' in group ? ` ${group.day}` : ''}: ${readsOf(group).map(numberOfRead).join(' ')}`);

describe('ticketGroups', () => {
  it('goes from open work to what is long merged, and leaves out what holds nothing', () => {
    const rows = [
      ...reads(
        rowOf('T-1', { state: 'gone' }),
        rowOf('T-2', { state: 'merged', landedAt: '2026-12-20T09:00:00.000Z' }),
        rowOf('T-3', { state: 'merged', landedAt: '2026-12-27T23:59:00.000Z' }),
        rowOf('T-4', { state: 'merged', landedAt: '2026-12-28T00:00:00.000Z' }),
        rowOf('T-5', { state: 'not-taken' }),
        rowOf('T-6', { state: 'at-rest', agentNow: 'nobody-seen' }),
      ),
      { kind: 'damaged', number: 'T-9' } as const,
    ];
    expect(drawn(ticketGroups(rows, NOW_MS))).toEqual(['open: T-6', 'not-taken: T-5', 'not-known: T-9 T-1', 'merged-today: T-4', 'merged-yesterday: T-3', 'merged-on 2026-12-20: T-2']);
    expect(ticketGroups([], NOW_MS)).toEqual([]);
  });

  it('goes on with older tickets on the days of the list, and has those nobody saw merged last', () => {
    const merged = (number: string, day: string) => rowOf(number, { state: 'merged', landedAt: `2026-12-${day}T09:00:00.000Z` });
    const listed = reads(rowOf('T-1', { state: 'gone' }), merged('T-5', '26'));
    const older = reads(merged('T-5', '26'), merged('T-4', '26'), rowOf('T-3', { state: 'gone' }), merged('T-2', '20'));
    expect(drawn(withOlder(listed, older, NOW_MS))).toEqual(['not-known: T-1', 'merged-on 2026-12-26: T-5 T-4', 'merged-on 2026-12-20: T-2', 'not-known-older: T-3']);
  });

  it('puts who waits longest before the newest at work, and those before the last word of who rests', () => {
    const rows = reads(
      rowOf('T-20', { state: 'at-rest', agentNow: 'nobody-seen', lastWordAt: '2026-12-28T15:14:00.000Z' }),
      rowOf('T-21', { state: 'not-begun', agentNow: 'nobody-seen', lastWordAt: '2026-12-28T15:26:00.000Z' }),
      rowOf('T-99', { state: 'working' }),
      rowOf('T-100', { state: 'not-begun', agentNow: 'works' }),
      rowOf('T-10', { state: 'waits-for-you', agentNow: 'waits-for-you', waitingSinceAt: null }),
      rowOf('T-11', { state: 'waits-for-you', agentNow: 'waits-for-you', waitingSinceAt: '2026-12-28T15:28:00.000Z' }),
      rowOf('T-12', { state: 'waits-for-you', agentNow: 'waits-for-you', waitingSinceAt: '2026-12-28T14:00:00.000Z' }),
    );
    expect(drawn(ticketGroups(rows, NOW_MS))).toEqual(['open: T-12 T-11 T-10 T-100 T-99 T-21 T-20']);
  });

  it('claims no day for a merge nobody dated, and puts it after the dated ones', () => {
    const rows = reads(rowOf('T-5', { state: 'merged', landedAt: null }), rowOf('T-4', { state: 'merged', landedAt: '2026-12-01T00:00:00.000Z' }));
    expect(drawn(ticketGroups(rows, NOW_MS))).toEqual(['merged-on 2026-12-01: T-4', 'merged-on null: T-5']);
  });
});

it('opens on the first ticket the list shows, also where Atlas cannot read it', () => {
  expect(firstTicketOf(ticketGroups(reads(rowOf('T-5', { state: 'not-taken' })), NOW_MS))).toBe('T-5');
  expect(firstTicketOf(ticketGroups([{ kind: 'newer', number: 'T-7' }], NOW_MS))).toBe('T-7');
  expect(firstTicketOf([])).toBeNull();
});

it('takes a ticket its agent closed for ended work until main has it, though its program is still open there', () => {
  const closed = { kind: 'closed', closedAt: '2026-12-28T14:52:00.000Z', left: 0 } as const;
  const ended = rowOf('T-2', { state: 'working', agentNow: 'works', report: closed });
  expect(endedUnmergedAt(ended)).toBe(closed.closedAt);
  expect(isWorkedOn(ended)).toBe(false);
  expect(endedUnmergedAt(rowOf('T-3', { state: 'merged', report: closed }))).toBeNull();
  expect(isWorkedOn(rowOf('T-4', { state: 'not-begun', agentNow: 'works' }))).toBe(true);
  expect(drawn(ticketGroups(reads(ended, rowOf('T-1')), NOW_MS))).toEqual(['open: T-1 T-2']);
});

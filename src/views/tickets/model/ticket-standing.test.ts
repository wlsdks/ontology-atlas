import { expect, it } from 'vitest';

import { standingOf } from '@/shared/lib/tickets/ticket-standing';

import { rowOf } from './ticket.fixture';

const closed = { kind: 'closed', closedAt: '2026-12-28T06:00:00.000Z', left: 0 } as const;

it.each([
  ['works', { state: 'working', agentNow: 'works' }],
  ['works', { state: 'not-begun', agentNow: 'works' }],
  ['rests', { state: 'at-rest', agentNow: 'nobody-seen' }],
  ['rests', { state: 'not-begun', agentNow: 'nobody-seen' }],
  ['not-known', { state: 'at-rest', agentNow: 'not-known' }],
  ['waits', { state: 'waits-for-you', agentNow: 'waits-for-you' }],
  ['done', { state: 'at-rest', agentNow: 'nobody-seen', report: closed }],
  ['merged', { state: 'merged', agentNow: 'nobody-seen', report: closed }],
  ['not-begun', { state: 'not-taken', agentNow: 'not-known' }],
  ['gone', { state: 'gone', agentNow: 'nobody-seen' }],
  ['not-known', { state: 'not-known', agentNow: 'not-known' }],
] as const)('is %s of %o', (standing, row) => {
  expect(standingOf(rowOf('T-1', row))).toBe(standing);
});

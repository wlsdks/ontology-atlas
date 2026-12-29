import { expect, it } from 'vitest';

import { rowOf } from './ticket.fixture';
import { standingOf } from './ticket-standing';

const closed = { kind: 'closed', closedAt: '2026-12-28T06:00:00.000Z', left: 0 } as const;

it.each([
  ['works', { state: 'working', agentNow: 'works' }],
  ['works', { state: 'not-begun', agentNow: 'works' }],
  ['rests', { state: 'at-rest', agentNow: 'nobody-seen' }],
  ['not-begun', { state: 'not-begun', agentNow: 'nobody-seen' }],
  ['waits', { state: 'waits-for-you', agentNow: 'waits-for-you' }],
  ['done', { state: 'at-rest', agentNow: 'nobody-seen', report: closed }],
  ['merged', { state: 'merged', agentNow: 'nobody-seen', report: closed }],
  ['not-begun', { state: 'not-taken', agentNow: 'not-known' }],
  ['gone', { state: 'gone', agentNow: 'nobody-seen' }],
  ['not-known', { state: 'not-known', agentNow: 'not-known' }],
] as const)('is %s of %o', (standing, row) => {
  expect(standingOf(rowOf('T-1', row))).toBe(standing);
});

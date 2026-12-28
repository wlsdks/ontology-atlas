import { expect, it } from 'vitest';

import type { LeftGroup, LeftInTicket } from '@/shared/contract/tickets';

import { leftLines } from './left-lines';

const left = (line: string, settled: LeftInTicket['settled'] = null): LeftInTicket => ({ line, heading: 'left-out', about: `about ${line}`, text: `left ${line}`, settledBy: 'agent', settled, alsoLeftBy: 0 });

it('tells the lines that stand open from the settled ones, and finds the group of one that other tickets left too', () => {
  const settledAt = '2026-12-29T08:00:00.000Z';
  const again: LeftGroup = { about: 'installed app', tickets: 3, lines: [{ ticket: 'T-464', line: 'L1', text: '' }, { ticket: 'T-466', line: 'L2', text: '' }], leftBy: [] };
  const { open, settled } = leftLines('T-466', [left('L1'), left('L2'), left('L3', { kind: 'by-ticket', settledAt, ticket: 'T-475' }), left('L4', { kind: 'not-needed', settledAt })], [again]);
  expect(open.map(({ line, again: group }) => [line, group?.about ?? null])).toEqual([['L1', null], ['L2', 'installed app']]);
  expect(settled.map(({ line }) => line)).toEqual(['L3', 'L4']);
});

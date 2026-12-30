import { expect, it } from 'vitest';

import { FIXTURE_NOW_MS as NOW, sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';

import { sessionCardsOf } from './session-cards';

const run = (number: number, name: string, endedAtMs: number | null, worktreeId = 'a') => sessionOf(number, { worktreeId }, { name, endedAtMs });
const numbers = (sessions: Parameters<typeof sessionCardsOf>[0], selected: string | null = null) => sessionCardsOf(sessions, selected).map(({ number }) => number);

it('gives a task that was continued one card, its newest run', () => {
  expect(numbers([run(1, 'Refunds', NOW), run(2, 'Refunds', NOW), run(3, 'Coupons', NOW)])).toEqual([2, 3]);
  expect(numbers([run(1, 'Refunds', NOW), run(2, 'Refunds', null)])).toEqual([2]);
});

it('keeps every program that runs, the same name in another worktree and the card that is open', () => {
  expect(numbers([run(1, 'Refunds', null), run(2, 'Refunds', null)])).toEqual([1, 2]);
  expect(numbers([run(1, 'Refunds', NOW), run(2, 'Refunds', NOW, 'b')])).toEqual([1, 2]);
  const [earlier, later] = [run(1, 'Refunds', NOW), run(2, 'Refunds', NOW)];
  expect(numbers([earlier, later], earlier.key)).toEqual([1, 2]);
});

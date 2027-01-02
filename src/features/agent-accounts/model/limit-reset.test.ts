import { expect, it } from 'vitest';

import { limitResetOf } from './limit-reset';

const HOUR = 3_600_000;
const HIT = Date.UTC(2027, 0, 2, 12, 54);
const limit = (percent: number, resetsInHours: number) => ({ percent, resetsAt: HIT + resetsInHours * HOUR });
const told = (fiveHour: ReturnType<typeof limit> | null, weekly: ReturnType<typeof limit> | null) => ({ fiveHour, weekly, readAt: HIT });

it('tells the reset of the window that is full, and the later one where both are', () => {
  expect(limitResetOf(told(limit(100, 3), limit(40, 50)), HIT, HIT)).toEqual({ is: 'ahead', atMs: HIT + 3 * HOUR });
  expect(limitResetOf(told(limit(100, 3), limit(101, 50)), HIT, HIT)).toEqual({ is: 'ahead', atMs: HIT + 50 * HOUR });
  expect(limitResetOf(told(limit(100, 3), limit(40, 50)), HIT, HIT + 3 * HOUR)).toEqual({ is: 'passed', atMs: HIT + 3 * HOUR });
});

it('knows by a window that began since that the one before is over', () => {
  expect(limitResetOf(told(limit(2, 8), limit(40, 50)), HIT, HIT + 4 * HOUR)).toEqual({ is: 'passed', atMs: null });
  expect(limitResetOf(told(limit(2, 8), limit(100, 50)), HIT, HIT + 4 * HOUR), 'the week is still full').toEqual({ is: 'ahead', atMs: HIT + 50 * HOUR });
});

it('says nothing where no window that was told is the one that was met', () => {
  expect(limitResetOf(null, HIT, HIT)).toEqual({ is: 'unknown' });
  expect(limitResetOf(told(limit(97, 3), limit(40, 50)), HIT, HIT)).toEqual({ is: 'unknown' });
  expect(limitResetOf(told(limit(100, -1), null), HIT, HIT), 'of a window before').toEqual({ is: 'unknown' });
});

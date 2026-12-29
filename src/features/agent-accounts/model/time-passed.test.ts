import { expect, it } from 'vitest';

import { timePassed } from './time-passed';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const now = Date.UTC(2026, 11, 30, 9, 0);
const fiveHour = (resetsIn: number, readAgo = 0) => timePassed({ window: 'fiveHour', resetsAt: now + resetsIn, readAt: now - readAgo }, now);
const weekly = (resetsIn: number) => timePassed({ window: 'weekly', resetsAt: now + resetsIn, readAt: now }, now);

it('says how much of each window is over by its own length', () => {
  expect(fiveHour(2 * HOUR)).toBeCloseTo(0.6);
  expect(weekly(3.5 * DAY)).toBeCloseTo(0.5);
  expect(fiveHour(5 * HOUR), 'a window that has just begun').toBe(0);
  expect(fiveHour(1)).toBeCloseTo(1);
});

it('says nothing of a window whose reset is past', () => {
  expect(fiveHour(0)).toBeNull();
  expect(fiveHour(-HOUR)).toBeNull();
});

it('says nothing of a reset further away than the window is long', () => {
  expect(fiveHour(5 * HOUR + 1)).toBeNull();
  expect(weekly(7 * DAY + 1)).toBeNull();
  expect(weekly(5 * HOUR + 1), 'which is the length of its own window').not.toBeNull();
});

it('says nothing beside a reading of more than an hour ago', () => {
  expect(fiveHour(2 * HOUR, HOUR)).not.toBeNull();
  expect(fiveHour(2 * HOUR, HOUR + 1)).toBeNull();
});

it('says nothing once the clock was set back behind the reading, and bears a page that ticks once a minute', () => {
  expect(fiveHour(2 * HOUR, -60_000)).toBeCloseTo(0.6);
  expect(fiveHour(2 * HOUR, -60_001)).toBeNull();
});

it('says nothing once the clock was set forward, which makes the reading an old one', () => {
  const resetsAt = now + 4 * HOUR;
  expect(timePassed({ window: 'fiveHour', resetsAt, readAt: now }, now + 2 * HOUR)).toBeNull();
});

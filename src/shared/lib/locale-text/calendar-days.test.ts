import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { calendarDaysBetween } from './calendar-days';

describe('calendar days between two times', () => {
  // Pinned so the midnight case is the same on every machine.
  let originalTz: string | undefined;
  beforeAll(() => {
    originalTz = process.env.TZ;
    process.env.TZ = 'Asia/Seoul';
  });
  afterAll(() => {
    process.env.TZ = originalTz;
  });

  it('counts 23:00 yesterday seen at 08:00 today as one day, though only nine hours passed', () => {
    expect(calendarDaysBetween(Date.parse('2026-11-28T23:00:00+09:00'), Date.parse('2026-11-29T08:00:00+09:00'))).toBe(1);
  });

  it('counts 00:10 and 23:50 of one day as the same day', () => {
    expect(calendarDaysBetween(Date.parse('2026-11-29T00:10:00+09:00'), Date.parse('2026-11-29T23:50:00+09:00'))).toBe(0);
  });

  it('counts the night the clocks move as one day, though it is an hour short', () => {
    process.env.TZ = 'America/New_York';
    expect(calendarDaysBetween(Date.parse('2026-03-08T12:00:00-04:00'), Date.parse('2026-03-09T09:00:00-04:00'))).toBe(1);
    process.env.TZ = 'Asia/Seoul';
  });

  it('is negative for a time in the future', () => {
    expect(calendarDaysBetween(Date.parse('2026-11-30T01:00:00+09:00'), Date.parse('2026-11-29T23:00:00+09:00'))).toBe(-1);
  });
});

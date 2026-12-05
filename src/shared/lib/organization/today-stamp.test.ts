import { describe, expect, it } from 'vitest';

import { daysBefore, todayStamp } from './today-stamp';

describe('the days the organization commands take', () => {
  it('writes today in the person’s own calendar', () => {
    expect(todayStamp(new Date(2026, 11, 5, 23, 59))).toBe('2026-12-05');
  });

  it('counts back across a month and a year', () => {
    expect(daysBefore('2026-12-05', 7)).toBe('2026-11-28');
    expect(daysBefore('2027-01-03', 7)).toBe('2026-12-27');
    expect(daysBefore('2026-03-01', 1)).toBe('2026-02-28');
  });
});

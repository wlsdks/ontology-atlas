import { expect, it } from 'vitest';

import { dayStartsBefore, monthLabels } from './DayStrip';
import { ranFor, shortDuration } from './durations';

it('tells how long a ticket took in one unit, rounded', () => {
  const minute = 60_000;
  expect([0.2, 29, 59.6, 89, 376, 23.4 * 60, 23.6 * 60, 50 * 60].map((minutes) => shortDuration(minutes * minute, 'en'))).toEqual(['1m', '29m', '1h', '1h', '6h', '23h', '1d', '2d']);
  expect(['ko', 'ja', 'zh'].map((locale) => shortDuration(376 * minute, locale))).toEqual(['6시간', '6時間', '6小时']);
  expect(ranFor({ beganAt: '2026-12-31T08:00:00.000Z', endedAt: null })).toBeNull();
});

it('sets each month of the strip under the line of now, apart from the next, and cuts none', () => {
  for (const day of [1, 2, 3, 15, 28]) {
    for (const heightPx of [700, 1_000]) {
      const dayPx = (heightPx - 34) / 90;
      const labels = monthLabels(dayStartsBefore(new Date(2027, 0, day, 12).getTime()).map((startsAt) => ({ startsAt })), dayPx, heightPx);
      expect(labels.length).toBeGreaterThanOrEqual(3);
      expect(labels[0]!.top).toBe(30 + 8);
      expect(labels.slice(1).filter(({ top }, at) => top - labels[at]!.top < 14)).toEqual([]);
      expect(labels.at(-1)!.top + 12).toBeLessThanOrEqual(heightPx);
    }
  }
});

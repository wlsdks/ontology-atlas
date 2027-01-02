import { expect, it } from 'vitest';

import { AXIS_PX, BARS, barsOf, ticksOf } from './time-axis';

const at = (hour: number, minute: number) => Date.UTC(2027, 0, 2, hour, minute);
const span = (from: number, to: number) => ({ beganAt: new Date(from).toISOString(), endedAt: new Date(to).toISOString() });
const clock = (ms: number) => new Date(ms).toISOString().slice(11, 16);

it('names round times that have room between both ends', () => {
  const named = (fromMs: number, toMs: number, offsetMs = 0) => ticksOf({ fromMs, toMs }, offsetMs).map(({ atMs }) => clock(atMs));
  expect(named(at(14, 10), at(16, 25))).toEqual(['15:00', '16:00']);
  expect(named(at(14, 10), at(14, 12))).toEqual([]);
  expect(named(at(0, 0), at(23, 59))).toEqual(['06:00', '12:00', '18:00']);
  // In a zone half an hour ahead the full hours lie elsewhere.
  expect(named(at(14, 10), at(16, 25), 30 * 60_000)).toEqual(['15:30']);
});

it('keeps the words of two times apart, however long Atlas was closed', () => {
  for (let minutes = 1; minutes < 60 * 24 * 20; minutes = Math.ceil(minutes * 1.3)) {
    const ticks = ticksOf({ fromMs: at(14, 10), toMs: at(14, 10 + minutes) }, 0);
    ticks.forEach(({ px }, index) => expect(px - (ticks[index - 1]?.px ?? 0), `${minutes} min`).toBeGreaterThanOrEqual(80));
    expect((ticks.at(-1)?.px ?? 0), `${minutes} min`).toBeLessThan(AXIS_PX - 50);
  }
});

it('draws a bar for each stretch something was drawn in, and none after the last', () => {
  const closed = { fromMs: 0, toMs: BARS * 1000 };
  expect(barsOf([span(0, 1500), span(3000, 3250), span(3500, 3750)], closed)).toEqual([1, 0.5, 0, 0.5]);
  expect(barsOf([span(-5000, 999_000)], closed)).toEqual(Array.from({ length: BARS }, () => 1));
  expect(barsOf([span(2100, 2100)], closed)).toHaveLength(3);
  expect(barsOf([], closed)).toEqual([]);
});

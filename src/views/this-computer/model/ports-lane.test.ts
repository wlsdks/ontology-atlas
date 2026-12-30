import { expect, it } from 'vitest';

import { barOf, laneOf, wordPlace } from './ports-lane';

const NOW = new Date(2026, 11, 30, 13, 29).getTime();
const ago = (minutes: number) => NOW - minutes * 60_000;
const hours = (startsMs: number[]) => laneOf(startsMs, NOW, 620).hours.map(({ atMs }) => new Date(atMs).getHours());

it('takes the shortest scale that holds the earliest start, and leaves out an hour too near to now', () => {
  expect(hours([ago(4)])).toEqual([11, 12, 13]);
  expect(hours([ago(181)])).toEqual([8, 10, 12]);
  expect(hours([ago(26 * 60)])).toEqual([16, 0, 8]);
  expect(laneOf([], new Date(2026, 11, 30, 13, 5).getTime(), 620).hours.map(({ x }) => x < 500)).toEqual([true, true]);
});

it('leaves hours out of a short lane until they stand apart', () => {
  for (const minutes of [4, 181, 400, 26 * 60]) {
    for (const width of [130, 178, 240, 620]) {
      const { hours: shown, now } = laneOf([ago(minutes)], NOW, width);
      const xs = [...shown.map(({ x }) => x), now];
      expect(xs.slice(1).every((x, index) => x - xs[index]! >= 40), `${minutes} min in ${width} px`).toBe(true);
    }
  }
  expect(laneOf([ago(76)], NOW, 178).hours.map(({ atMs }) => new Date(atMs).getHours())).toEqual([12]);
});

it('draws a server just started, and one from before the lane from its edge', () => {
  const lane = laneOf([ago(26 * 60), ago(0)], NOW, 620);
  expect(barOf(lane, ago(0), null)).toEqual({ left: 528, width: 12, isCut: false });
  expect(barOf(lane, ago(26 * 60), null)).toEqual({ left: 0, width: 540, isCut: true });
});

it('puts a word where it has room, and nowhere over an edge', () => {
  const lane = 620;
  expect(wordPlace({ left: 528, width: 12, isCut: false }, lane, 70, ['before', 'start'])).toEqual({ side: 'before', left: 448 });
  expect(wordPlace({ left: 20, width: 520, isCut: false }, lane, 70, ['before', 'start'])).toEqual({ side: 'start', left: 28 });
  expect(wordPlace({ left: 20, width: 40, isCut: false }, lane, 70, ['before', 'start'])).toBeNull();
  expect(wordPlace({ left: 100, width: 440, isCut: false }, lane, 90, ['after'])).toBeNull();
});

import { expect, it } from 'vitest';

import { LEDGE_SLIDE_MS, slideMsAt, walkMs } from './ledge-pace';

it('is over the start at once, past half the way before half the time, and over the end when the slide ends', () => {
  expect([slideMsAt(-1), slideMsAt(0), slideMsAt(0.75), slideMsAt(1), slideMsAt(2)]).toEqual([0, 0, LEDGE_SLIDE_MS / 2, LEDGE_SLIDE_MS, LEDGE_SLIDE_MS]);
});

it('walks a whole year within a second, and the next week in less than a quarter of one', () => {
  expect(walkMs(-1170)).toBe(1000);
  expect(walkMs(23)).toBeLessThan(250);
});

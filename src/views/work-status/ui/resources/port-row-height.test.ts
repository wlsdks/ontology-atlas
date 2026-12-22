import { describe, expect, it } from 'vitest';

import { extraHeight, isLowRow, portRowHeight } from './port-row-height';

describe('a port row', () => {
  it('is at its tallest while the list fits, then as low as it needs, and never too low for its two lines', () => {
    expect(portRowHeight(470, 64, [1, 1, 2])).toBe(64);
    expect(portRowHeight(470, 64, Array.from({ length: 9 }, () => 1))).toBe(52);
    expect(portRowHeight(470, 64, Array.from({ length: 30 }, () => 1))).toBe(46);
    expect(portRowHeight(470, 64, [])).toBe(64);
  });

  it('grows by a line for each port past the second, eight of them and a count at most', () => {
    expect([1, 2, 3, 8, 9, 40].map(extraHeight)).toEqual([0, 0, 20, 120, 140, 140]);
    expect(portRowHeight(300, 64, [1, 1, 1, 1, 4])).toBe(52);
  });

  it('is low when a question has room for one line of what it does', () => {
    expect([46, 55, 56, 64].map(isLowRow)).toEqual([true, true, false, false]);
  });
});

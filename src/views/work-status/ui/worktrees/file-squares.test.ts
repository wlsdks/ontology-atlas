import { describe, expect, it } from 'vitest';

import { justChanged, squareLayout } from './file-squares';

describe('squareLayout', () => {
  it('gives each file a square, up to three lines', () => {
    expect(squareLayout(1, 700)).toEqual({ perLine: 64, shown: 1, lines: 1 });
    expect(squareLayout(65, 700)).toEqual({ perLine: 64, shown: 65, lines: 2 });
    expect(squareLayout(500, 700)).toEqual({ perLine: 64, shown: 192, lines: 3 });
  });

  it('fits the last square of a line without its gap', () => {
    expect(squareLayout(9, 29).perLine).toBe(3);
    expect(squareLayout(9, 28).perLine).toBe(2);
    expect(squareLayout(2, 0)).toEqual({ perLine: 1, shown: 2, lines: 2 });
  });
});

describe('justChanged', () => {
  it('counts files written in the last minute and none of unknown time', () => {
    const at = (secondsAgo: number | null) => ({ path: 'sample.ts', changedAt: secondsAgo === null ? null : 1000 - secondsAgo, isNew: false });
    expect(justChanged([at(1), at(59), at(60), at(null)], 1_000_000)).toBe(2);
  });
});

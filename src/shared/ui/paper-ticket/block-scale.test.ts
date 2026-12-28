import { describe, expect, it } from 'vitest';

import { blockScale, type PlaceSize } from './block-scale';

/** The rows of a 300px column that one place's blocks fill at the scale. */
const rowsFilled = ({ files, lines }: PlaceSize, { sharePercent, isSmall }: ReturnType<typeof blockScale>) => (files * (isSmall ? 11 : 17)) / 300 + (lines * sharePercent) / 100;

describe('blockScale', () => {
  it('lets a place of few files fill one row at most, and one of many three', () => {
    const [few, many] = [{ files: 10, lines: 900 }, { files: 37, lines: 2_400 }];
    expect(rowsFilled(few, blockScale([few]))).toBeCloseTo(0.98, 1);
    expect(rowsFilled(many, blockScale([many]))).toBeCloseTo(2.95, 1);
    expect(rowsFilled(few, blockScale([few, many]))).toBeLessThanOrEqual(1);
  });

  it('goes by the place that needs most room, so one line is as long everywhere', () => {
    const [small, large] = [{ files: 1, lines: 4 }, { files: 4, lines: 1_200 }];
    expect(blockScale([small, large])).toEqual(blockScale([large]));
    expect(blockScale([small]).sharePercent).toBe(1);
  });

  it('shrinks the blocks once one place has more files than three rows hold, and gives up their length before their number', () => {
    expect(blockScale([{ files: 45, lines: 100 }]).isSmall).toBe(false);
    expect(blockScale([{ files: 46, lines: 100 }]).isSmall).toBe(true);
    expect(blockScale([{ files: 203, lines: 5_000 }])).toEqual({ sharePercent: 0, isSmall: true });
  });

  it('gives no place or no counted line a scale that still draws', () => {
    expect(blockScale([])).toEqual({ sharePercent: 1, isSmall: false });
    expect(blockScale([{ files: 3, lines: 0 }])).toEqual({ sharePercent: 1, isSmall: false });
  });
});

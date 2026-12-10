import { describe, expect, it } from 'vitest';
import { fitPlaceHead } from './place-fit';

/** Each character is 7 px wide, the ellipsis 9 px. */
const widthOf = (count: number) => count * 7;

describe('fitPlaceHead', () => {
  it('keeps the whole head when it fits', () => {
    expect(fitPlaceHead(widthOf, 10, 9, 70)).toBeNull();
  });

  it('keeps the most characters that fit with the ellipsis after them', () => {
    // 7 characters (49) + ellipsis (9) = 58 fits 60; 8 would be 65.
    expect(fitPlaceHead(widthOf, 20, 9, 60)).toBe(7);
  });

  it('keeps none when only the ellipsis fits', () => {
    expect(fitPlaceHead(widthOf, 20, 9, 10)).toBe(0);
  });

  it('reads a width a logarithmic number of times', () => {
    let reads = 0;
    fitPlaceHead((count) => (reads += 1, count * 7), 1024, 9, 3000);
    expect(reads).toBeLessThanOrEqual(12);
  });
});

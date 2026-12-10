import { describe, expect, it } from 'vitest';
import { fitPlaceHead, graphemeCuts } from './place-fit';

/** Each UTF-16 unit is 7 px wide, the ellipsis 9 px. */
const widthOf = (count: number) => count * 7;
const every = (length: number) => Array.from({ length: length + 1 }, (_, index) => index);

describe('fitPlaceHead', () => {
  it('keeps the whole head when it fits', () => {
    expect(fitPlaceHead(widthOf, every(10), 9, 70)).toBeNull();
  });

  it('keeps the most characters that fit with the ellipsis after them', () => {
    // 7 characters (49) + ellipsis (9) = 58 fits 60; 8 would be 65.
    expect(fitPlaceHead(widthOf, every(20), 9, 60)).toBe(7);
  });

  it('keeps none when only the ellipsis fits', () => {
    expect(fitPlaceHead(widthOf, every(20), 9, 10)).toBe(0);
  });

  it('reads a width a logarithmic number of times', () => {
    let reads = 0;
    fitPlaceHead((count) => (reads += 1, count * 7), every(1024), 9, 3000);
    expect(reads).toBeLessThanOrEqual(12);
  });

  it('cuts only where a character as read ends', () => {
    // "ab" then a two-unit emoji: 4 units fit beside the ellipsis, but 4 splits the emoji's pair.
    const head = 'ab😀cd';
    const kept = fitPlaceHead(widthOf, graphemeCuts(head), 9, 4 * 7 + 9);
    expect(kept).toBe(4);
    expect(fitPlaceHead(widthOf, graphemeCuts(head), 9, 3 * 7 + 9)).toBe(2);
  });
});

describe('graphemeCuts', () => {
  it('keeps an emoji whole, joiners and modifiers included', () => {
    const coder = '\u{1F469}‍\u{1F4BB}';
    const wave = '\u{1F44B}\u{1F3FD}';
    expect(graphemeCuts(`a${coder}b${wave}`)).toEqual([0, 1, 1 + coder.length, 2 + coder.length, 2 + coder.length + wave.length]);
  });

  it('keeps a Hangul syllable stored as jamo (NFD) whole', () => {
    const name = '한글'.normalize('NFD');
    expect(name.length).toBe(6);
    expect(graphemeCuts(name)).toEqual([0, 3, 6]);
    // At 7 px a unit, room for 5 units beside the ellipsis keeps the first syllable, never 5 jamo.
    expect(fitPlaceHead(widthOf, graphemeCuts(`${name}x`), 9, 5 * 7 + 9)).toBe(3);
  });
});

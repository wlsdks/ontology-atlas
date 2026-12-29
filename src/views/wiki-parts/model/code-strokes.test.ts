import { describe, expect, it } from 'vitest';

import { lineForms, pieceHeights, strokesPath } from './code-strokes';

const FRAME = { left: 0, width: 100, height: 20, step: 2, thickest: 2 };

describe('the code column', () => {
  it('gives each piece its share of the height and keeps the whole at the height of the words', () => {
    const heights = pieceHeights([600, 300, 100], 506);
    expect(heights).toEqual([300, 150, 50]);
  });

  it('keeps a one-line piece visible and takes its height off the tallest', () => {
    const heights = pieceHeights([999, 1], 503);
    expect(heights[1]).toBe(6);
    expect(heights[0]! + heights[1]!).toBeCloseTo(500);
  });

  it('leaves a large change no taller than its row allows, and the others as they are', () => {
    expect(pieceHeights([800, 100, 100], 1006, [172, 172])).toEqual([172, 100, 100]);
  });

  it('draws a small part short', () => {
    expect(pieceHeights([4], 800)).toEqual([20]);
  });

  it('draws one stroke for a line, none for an empty one, and leaves lines out rather than overlap', () => {
    expect(strokesPath(lineForms([0, 10, 0, 0, 4, 8]), FRAME).match(/M/g)).toHaveLength(2);
    const many = Array.from({ length: 200 }, () => [0, 30]).flat();
    expect(strokesPath(lineForms(many), FRAME).match(/M/g)).toHaveLength(10);
  });
});

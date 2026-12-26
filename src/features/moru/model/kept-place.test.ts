import { describe, expect, it } from 'vitest';

import { keepPlace, placeInWindow, placeOfDrop } from './kept-place';

const wide = { width: 1512, height: 900 };

describe('the kept place', () => {
  it('stays in its corner in another window', () => {
    const kept = keepPlace({ x: 1412, y: 820 }, wide);
    expect(kept).toEqual({ side: 'right', fromSide: 100, end: 'bottom', fromEnd: 80 });
    expect(placeInWindow(kept, 64, { width: 1040, height: 720 })).toEqual({ x: 940, y: 640 });
  });

  it('is drawn whole in a small window and comes back when the window grows', () => {
    const kept = keepPlace({ x: 700, y: 400 }, wide);
    expect(placeInWindow(kept, 128, { width: 400, height: 300 })).toEqual({ x: 344, y: 296 });
    expect(placeInWindow(kept, 128, wide)).toEqual({ x: 700, y: 400 });
  });

  it('is given up by a drop within 48 of his corner, and kept beyond it', () => {
    const corner = { right: 24, line: 106 };
    expect(placeOfDrop({ x: 1462, y: 154 }, corner, 64, wide)).toBeNull();
    expect(placeOfDrop({ x: 1462, y: 155 }, corner, 64, wide)).toEqual({ side: 'right', fromSide: 50, end: 'top', fromEnd: 155 });
  });
});

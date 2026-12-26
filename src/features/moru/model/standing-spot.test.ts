import { describe, expect, it } from 'vitest';

import { keepPlace } from './kept-place';
import { standingSpot } from './standing-spot';

const window = { width: 1040, height: 720 };
const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height });
const put = { x: 1008, y: 684 };
const kept = keepPlace(put, window);
const screen = { window, corner: { right: 24, top: 72 } };

describe('standingSpot', () => {
  it('is his corner, his right edge and his head on its edges, while nobody has put him elsewhere', () => {
    expect(standingSpot(null, 64, { ...screen, controls: [] })).toEqual({ feet: { x: 990, y: 104 }, size: 64 });
    expect(standingSpot(null, 128, { ...screen, controls: [] })).toEqual({ feet: { x: 964, y: 134 }, size: 128 });
    expect(standingSpot(null, 32, { ...screen, controls: [] })).toEqual({ feet: { x: 1004, y: 92 }, size: 32 });
  });

  it('keeps his chosen size beside a control in the corner, and is small where that has no room within 96', () => {
    expect(standingSpot(null, 64, { ...screen, controls: [box(900, 30, 116, 90)] })).toEqual({ feet: { x: 990, y: 156 }, size: 64 });
    expect(standingSpot(null, 64, { ...screen, controls: [box(700, 0, 300, 720)] })).toEqual({ feet: { x: 1016, y: 92 }, size: 32 });
  });

  it('is where he was put, at his chosen size, while that is clear', () => {
    expect(standingSpot(kept, 64, { ...screen, controls: [] })).toEqual({ feet: put, size: 64 });
  });

  it('makes him small before it moves him: into the gutter beside a page’s controls', () => {
    expect(standingSpot(kept, 64, { ...screen, controls: [box(500, 0, 500, 720)] })).toEqual({ feet: { x: 1016, y: 684 }, size: 32 });
  });

  it('is the corner, at his chosen size, once the nearest clear point is farther than 96', () => {
    expect(standingSpot(kept, 64, { ...screen, controls: [box(928, 200, 112, 520)] })).toEqual({ feet: { x: 912, y: 684 }, size: 32 });
    expect(standingSpot(kept, 64, { ...screen, controls: [box(927, 200, 113, 520)] })).toEqual({ feet: { x: 990, y: 104 }, size: 64 });
  });
});

import { describe, expect, it } from 'vitest';

import { keepPlace } from './kept-place';
import { standingSpot } from './standing-spot';

const window = { width: 1040, height: 720 };
const rail = { width: 64, lastTileBottom: 560, settingsTop: 660 };
const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height });
const ON_RAIL = { feet: { x: 32, y: 636 }, onRail: true };
const put = { x: 1008, y: 684 };
const kept = keepPlace(put, window);
const screen = { window, rail, mapLineTop: null };

describe('standingSpot', () => {
  it('is where he was put, at his chosen size, while that is clear', () => {
    expect(standingSpot(kept, 64, { ...screen, controls: [] })).toEqual({ feet: put, size: 64, onRail: false });
  });

  it('makes him small before it moves him: into the gutter beside a page’s controls', () => {
    expect(standingSpot(kept, 64, { ...screen, controls: [box(500, 0, 500, 720)] })).toEqual({ feet: { x: 1016, y: 684 }, size: 32, onRail: false });
  });

  it('is the rail, at his chosen size, once the nearest clear point is farther than 96', () => {
    expect(standingSpot(kept, 64, { ...screen, controls: [box(928, 0, 112, 720)] })).toEqual({ feet: { x: 912, y: 684 }, size: 32, onRail: false });
    expect(standingSpot(kept, 64, { ...screen, controls: [box(927, 0, 113, 720)] })).toEqual({ ...ON_RAIL, size: 64 });
  });

  it('is the nearest clear point, small, where the rail has no room either', () => {
    expect(standingSpot(kept, 64, { ...screen, rail: null, controls: [box(800, 0, 240, 720)] })).toEqual({ feet: { x: 784, y: 684 }, size: 32, onRail: false });
  });

  it('keeps his chosen size beside the rail where nobody put him, and is small on it when even that has no room', () => {
    expect(standingSpot(null, 128, { ...screen, controls: [box(70, 600, 200, 60)] })).toEqual({ feet: { x: 56, y: 596 }, size: 128, onRail: false });
    expect(standingSpot(null, 128, { ...screen, controls: [box(70, 300, 970, 420)] })).toEqual({ ...ON_RAIL, size: 32 });
  });

  it('is bottom right at his chosen size where nobody put him and the rail has no room', () => {
    expect(standingSpot(null, 64, { ...screen, rail: null, controls: [] })).toEqual({ feet: { x: 1008, y: 704 }, size: 64, onRail: false });
  });
});

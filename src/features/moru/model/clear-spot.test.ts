import { describe, expect, it } from 'vitest';

import { nearestClearSpot } from './clear-spot';

const window = { width: 1000, height: 800 };
const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height });

describe('nearestClearSpot', () => {
  it('leaves him where he is when his body meets no control', () => {
    expect(nearestClearSpot({ x: 500, y: 400 }, 64, window, [box(530, 380, 40, 20)])).toEqual({ x: 500, y: 400 });
  });

  it('moves him the shortest way off a control, 4 px clear of it', () => {
    expect(nearestClearSpot({ x: 500, y: 400 }, 64, window, [box(480, 390, 200, 40)])).toEqual({ x: 500, y: 386 });
  });

  it('takes the nearest corner between two controls when each short way is closed', () => {
    const spot = nearestClearSpot({ x: 500, y: 400 }, 64, window, [box(480, 390, 200, 40), box(400, 340, 300, 45)]);
    expect(spot).toEqual({ x: 450, y: 421 });
  });

  it('never leaves the window to be clear', () => {
    expect(nearestClearSpot({ x: 500, y: 796 }, 64, window, [box(0, 770, 1000, 30)])?.y).toBe(766);
  });

  it('finds nothing when the whole window is controls, or when what is free is farther than asked', () => {
    expect(nearestClearSpot({ x: 500, y: 400 }, 64, window, [box(0, 0, 1000, 800)])).toBeNull();
    expect(nearestClearSpot({ x: 500, y: 400 }, 64, window, [box(480, 390, 200, 40)], 13)).toBeNull();
    expect(nearestClearSpot({ x: 500, y: 400 }, 64, window, [box(480, 390, 200, 40)], 14)).toEqual({ x: 500, y: 386 });
  });
});

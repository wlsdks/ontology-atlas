import { describe, expect, it } from 'vitest';

import { keepPlace } from './kept-place';
import { standingSpot } from './standing-spot';

const window = { width: 1040, height: 720 };
const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height });
const put = { x: 500, y: 400 };
const kept = keepPlace(put, window);
const screen = { window, corner: { right: 24, line: 106 } };

describe('standingSpot', () => {
  it.each([[64, { x: 990, y: 106 }], [128, { x: 964, y: 136 }], [32, { x: 1004, y: 106 }]] as const)('is his corner at %s px while nobody has put him elsewhere, whatever stands there', (size, feet) => {
    expect(standingSpot(null, size, { ...screen, controls: [box(900, 30, 140, 90)] })).toEqual({ feet, size });
  });

  it('is where he was put while his body keeps 4 px from every control, else his corner', () => {
    expect(standingSpot(kept, 64, { ...screen, controls: [box(530, 380, 40, 20)] }).feet).toEqual(put);
    expect(standingSpot(kept, 64, { ...screen, controls: [box(529, 380, 40, 20)] })).toEqual({ feet: { x: 990, y: 106 }, size: 64 });
  });
});

import { describe, expect, it } from 'vitest';

import { keepPlace } from './kept-place';
import { standingSpot } from './standing-spot';

const window = { width: 1040, height: 720 };
const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height });
const put = { x: 500, y: 400 };
const kept = keepPlace(put, window);
const screen = { window, corner: { right: 24, line: 106 } };

describe('standingSpot', () => {
  it.each([[64, { x: 990, y: 106 }], [32, { x: 1004, y: 106 }]] as const)('is his corner at %s px while nobody has put him elsewhere, whatever stands there', (size, feet) => {
    expect(standingSpot(null, size, { ...screen, controls: [box(900, 30, 140, 90)] })).toEqual({ feet, size });
  });

  it('is where he was put while his body keeps 4 px from every control, else his corner', () => {
    expect(standingSpot(kept, 64, { ...screen, controls: [box(530, 380, 40, 20)] }).feet).toEqual(put);
    expect(standingSpot(kept, 64, { ...screen, controls: [box(529, 380, 40, 20)] })).toEqual({ feet: { x: 990, y: 106 }, size: 64 });
  });

  it('is as large as chosen in the corner and where he was put, unless that covers a control', () => {
    const onTheBar = { window, corner: { right: 24, line: 44 } };
    const pageUnderTheBar = box(900, 70, 140, 20);
    expect(standingSpot(null, 128, { ...onTheBar, controls: [pageUnderTheBar] })).toEqual({ feet: { x: 964, y: 66 }, size: 128 });
    expect(standingSpot(null, 128, { ...onTheBar, controls: [box(890, 8, 40, 28)] })).toEqual({ feet: { x: 990, y: 44 }, size: 64 });
    expect(standingSpot(kept, 128, { ...onTheBar, controls: [] })).toEqual({ feet: put, size: 128 });
    expect(standingSpot(kept, 128, { ...onTheBar, controls: [box(530, 380, 40, 20)] })).toEqual({ feet: put, size: 64 });
  });
});

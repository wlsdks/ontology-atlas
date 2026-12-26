import { describe, expect, it } from 'vitest';

import { firstPlace, keepPlace, placeInWindow } from './kept-place';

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
});

describe('the first place', () => {
  const rail = { width: 64, lastTileBottom: 560, settingsTop: 660 };

  it('is on the rail while there is room between the last tile and Settings', () => {
    expect(firstPlace(64, { width: 1040, height: 720 }, rail, null)).toEqual({ feet: { x: 32, y: 636 }, onRail: true });
    expect(firstPlace(128, wide, rail, null).feet).toEqual({ x: 50, y: 816 });
  });

  it('is bottom right without that room, above the map line when there is one', () => {
    const tight = { ...rail, lastTileBottom: 615 };
    expect(firstPlace(64, wide, tight, 860)).toEqual({ feet: { x: 1480, y: 852 }, onRail: false });
    expect(firstPlace(64, wide, null, null).feet).toEqual({ x: 1480, y: 884 });
  });
});

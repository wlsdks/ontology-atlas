import { describe, expect, it } from 'vitest';

import { dotUnder, homeOf, nearestDot, openGeometry, plateNames, pointOf } from './field-geometry';
import { dotAt, readOfTwoFolders, twoFolders } from './field.fixture';

describe('openGeometry', () => {
  it('reads each dot in px and the folder it stands in', () => {
    const field = twoFolders();
    expect(pointOf(field, dotAt(2, 3))).toEqual({ x: 36, y: 54 });
    expect(homeOf(field, dotAt(2, 3, 1))).toMatchObject({ x: 300, w: 300 });
  });

  it('gives every dot one radius, the one its closest neighbours leave room for', () => {
    const read = readOfTwoFolders();
    const grids = [{ firstDot: 0, dots: 600, pitch: 40 }, { firstDot: 600, dots: 600, pitch: 5 }];
    expect(openGeometry({ ...read, leaves: grids }).dotRadius).toBeCloseTo(1.1);
    expect(openGeometry({ ...read, leaves: grids.slice(0, 1) }).dotRadius).toBe(1.8);
  });
});

describe('the dot under the pointer', () => {
  it('finds none in place of a hole, nor between two grids', () => {
    const field = twoFolders({ hole: dotAt(5, 5) });
    const at = pointOf(twoFolders(), dotAt(5, 5));
    expect(dotUnder(twoFolders(), at)).toBe(dotAt(5, 5));
    expect(dotUnder(field, at)).toBeNull();
    expect(dotUnder(field, { x: 290, y: 100 })).toBeNull();
  });

  it('reaches a light a few px away and no further', () => {
    const field = twoFolders();
    const { x, y } = pointOf(field, dotAt(5, 5));
    expect(nearestDot(field, [dotAt(5, 5), dotAt(20, 5)], { x: x + 11, y }, 12)).toBe(dotAt(5, 5));
    expect(nearestDot(field, [dotAt(5, 5)], { x: x + 13, y }, 12)).toBeNull();
  });
});

describe('plateNames', () => {
  it('says the pooled plate only where it has room, and nothing on a plate Rust left unnamed', () => {
    const field = twoFolders();
    const plates = [{ ...field.plates[0]!, name: '' }, { ...field.plates[1]!, kind: 'other' as const, name: '' }, { ...field.plates[1]!, kind: 'other' as const, name: '', h: 40 }];
    expect(plateNames({ ...field, plates }, 'others').map(({ name }) => name)).toEqual(['others']);
  });
});

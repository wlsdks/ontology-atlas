import { describe, expect, it } from 'vitest';

import { sessionOf } from '../../../model/monitor.fixture';
import { homeOf, pointOf, type Box } from './field-geometry';
import { changedIn, dotAt, lightOf, twoFolders } from './field.fixture';
import { marksOf } from './field-marks';
import { lightsUnder, placeLabels } from './field-tags';

const field = twoFolders();
const sessions = [1, 2].map(number => sessionOf(number, { worktreeId: `w${number}` }));
const changedTwice = (dot: number) => lightOf(dot, { uncommitted: [changedIn('w1', 1), changedIn('w2', 2)] });

function placed(lights: ReturnType<typeof lightOf>[]) {
  const lit = marksOf(lights, sessions);
  return placeLabels({ field, twice: lit.filter(mark => mark.twice), names: [], lit, advance: 7 });
}
const isInside = (home: Box, box: Box) => box.x >= home.x && box.y >= home.y && box.x + box.w <= home.x + home.w && box.y + box.h <= home.y + home.h;

describe('lightsUnder', () => {
  it('counts a light its box only touches, with the ring round it', () => {
    const box = { x: 10, y: 10, w: 20, h: 10 };
    const beside = (radius: number) => [{ x: 34, y: 15, radius }];
    expect(lightsUnder(box, beside(3))).toBe(0);
    expect(lightsUnder(box, beside(6))).toBe(1);
    expect(lightsUnder(box, [{ x: 12, y: 12, radius: 3 }, { x: 28, y: 18, radius: 3 }, { x: 90, y: 90, radius: 3 }])).toBe(2);
  });
});

describe('placeLabels', () => {
  it('labels a file changed twice with each owner once, off every light, with a line from its rim', () => {
    const dot = dotAt(5, 5);
    const [label] = placed([changedTwice(dot)]);
    expect(label).toMatchObject({ name: `file-${dot}.ts`, owners: [{ number: 1 }, { number: 2 }] });
    const at = pointOf(field, dot);
    expect(lightsUnder(label!, [{ ...at, radius: 6 }])).toBe(0);
    expect(Math.hypot(label!.lead.from.x - at.x, label!.lead.from.y - at.y)).toBeGreaterThan(3);
  });

  it('keeps every name inside its file’s folder, at each edge and corner', () => {
    for (const plate of [0, 1]) {
      for (const [column, row] of [[0, 0], [29, 0], [0, 19], [29, 19], [15, 0], [15, 19]] as const) {
        const dot = dotAt(column, row, plate);
        const [label] = placed([changedTwice(dot)]);
        expect(isInside(homeOf(field, dot), label!), `${column},${row} of ${plate}`).toBe(true);
      }
    }
  });

  it('leaves out a name that would hide a light, and names files that are not changed twice nowhere', () => {
    const at = dotAt(12, 10);
    const everywhere = Array.from({ length: 600 }, (_, dot) => dot).filter(dot => dot !== at).map(dot => lightOf(dot, { uncommitted: [changedIn('w1', 1)] }));
    expect(placed([...everywhere, changedTwice(at)])).toEqual([]);
  });
});

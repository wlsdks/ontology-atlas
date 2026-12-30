import { describe, expect, it } from 'vitest';

import { glide, lightBetween, lightOn, NO_LIGHT, rowsBetween } from './light';
import type { Box } from './moments';

const A: Box = [0, 0, 100, 50];
const B: Box = [200, 100, 300, 150];

describe('the light', () => {
  it('travels from one place to the next, and starts and ends exactly on them', () => {
    const [from, to] = [lightOn([{ box: A }]), lightOn([{ box: B, strength: 0.5 }])];
    expect(lightBetween(from, to, 0)).toEqual(from);
    expect(lightBetween(from, to, 1)).toEqual(to);
    expect(lightBetween(from, to, 0.5)).toEqual({ lit: [{ box: [100, 50, 200, 100], strength: 0.75 }], dark: 1 });
  });

  it('brightens a new place where it stands, and leaves one that goes where it was', () => {
    expect(lightBetween(lightOn([{ box: A }]), lightOn([{ box: A }, { box: B }]), 0).lit[1]).toEqual({ box: B, strength: 0 });
    expect(lightBetween(lightOn([{ box: A }, { box: B }]), lightOn([{ box: A }]), 1).lit[1]).toEqual({ box: B, strength: 0 });
  });

  it('darkens nothing where nothing is lit', () => {
    expect(lightOn([])).toEqual(NO_LIGHT);
  });

  it('eases from rest to rest', () => {
    const shares = [0, 0.1, 0.25, 0.5, 0.75, 1].map(glide);
    expect(shares[0]).toBeCloseTo(0, 3);
    expect(shares.at(-1)).toBeCloseTo(1, 3);
    expect(shares).toEqual(shares.toSorted((one, other) => one - other));
  });
});

describe('the rows of the list', () => {
  const row = (y: number): Box => [65, y, 288, 58];
  it('tells where each came from when one changed its place, and which rises over the others', () => {
    expect(rowsBetween({ ship: row(200), refund: row(260) }, { refund: row(200), ship: row(260), search: row(320) })).toEqual([
      { row: 'refund', from: row(260), to: row(200), rises: true },
      { row: 'ship', from: row(200), to: row(260), rises: false },
      { row: 'search', from: null, to: row(320), rises: false },
    ]);
  });

  it('moves nothing when all stand where they stood, or when there is no list', () => {
    expect(rowsBetween({ ship: row(200) }, { ship: row(201) })).toEqual([]);
    expect(rowsBetween(undefined, { ship: row(200) })).toEqual([]);
  });
});

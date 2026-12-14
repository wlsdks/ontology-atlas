import { describe, expect, it } from 'vitest';

import { litTrail } from './lit-trail';

const lit = (segments: ReturnType<typeof litTrail>) => segments.map((segment) => segment.lit);
const delays = (segments: ReturnType<typeof litTrail>) => segments.map((segment) => segment.delayMs);

describe('litTrail', () => {
  it('lights every wire before the selected stage and none after it', () => {
    expect(lit(litTrail(4, null, 0, 180))).toEqual([false, false, false, false]);
    expect(lit(litTrail(4, null, 2, 180))).toEqual([true, true, false, false]);
    expect(lit(litTrail(4, null, 4, 180))).toEqual([true, true, true, true]);
  });

  it('draws the first selection at once', () => {
    expect(delays(litTrail(4, null, 3, 180))).toEqual([0, 0, 0, 0]);
  });

  it('staggers the wires a forward move lights, nearest first, within one travel', () => {
    expect(delays(litTrail(4, 0, 4, 180))).toEqual([0, 45, 90, 135]);
    expect(delays(litTrail(4, 1, 3, 180))).toEqual([0, 0, 90, 0]);
  });

  it('retracts the wires a backward move darkens, farthest first', () => {
    const back = litTrail(4, 4, 1, 180);
    expect(lit(back)).toEqual([true, false, false, false]);
    expect(delays(back)).toEqual([0, 120, 60, 0]);
  });

  it('moves nothing when the selection stays', () => {
    expect(delays(litTrail(4, 2, 2, 180))).toEqual([0, 0, 0, 0]);
  });
});

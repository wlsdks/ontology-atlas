import { describe, expect, it } from 'vitest';
import { BREAK_ANGLE, needleAngle, passedAngle, pullOf, STILL } from './needle';

describe('the compass needle', () => {
  it('starts at the top and lies still in the break, once round', () => {
    expect(needleAngle(0)).toBe(0);
    for (const t of [STILL, STILL + 0.1, STILL + 1.2]) expect(needleAngle(t) % 360).toBeCloseTo(BREAK_ANGLE, 9);
  });

  it('never jumps, and lights the ring only forwards', () => {
    for (let t = 0; t < STILL + 1; t += 0.001) {
      expect(Math.abs(needleAngle(t + 0.001) - needleAngle(t))).toBeLessThan(0.5);
      expect(passedAngle(t + 0.001)).toBeGreaterThanOrEqual(passedAngle(t));
    }
  });

  it('turns toward a hand on either side of the break, and rests when nobody is there', () => {
    const middle = { x: 500, y: 500 };
    const pullAt = (x: number, y: number, k = 1) => pullOf({ x, y, k }, middle, 200);
    expect(pullAt(650, 500)).toBeGreaterThan(0);
    expect(pullAt(500, 350)).toBeLessThan(0);
    expect(pullAt(500, 350, 0)).toBe(0);
    expect(pullAt(500, 500)).toBeCloseTo(0);
    expect(pullAt(500 + 200 * 2.6, 500)).toBeCloseTo(0);
    expect(pullOf(undefined, middle, 200)).toBe(0);
  });
});

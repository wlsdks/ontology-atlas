import { describe, expect, it } from 'vitest';

import { sessionOf } from '../../../model/monitor.fixture';
import { changedIn, lightOf } from './field.fixture';
import { GLOW_MS, glowAt, nextGlowAtMs, risenWith } from './field-glow';
import { marksOf } from './field-marks';

const markAt = (dot: number, atMs: number) => marksOf([lightOf(dot, { uncommitted: [changedIn('a', atMs)] })], [sessionOf(1, { worktreeId: 'a' })]);

describe('glowAt', () => {
  it('rises past its strength, settles, holds a minute and goes out', () => {
    const strength = (afterMs: number) => glowAt(0, 0, afterMs, false);
    expect(strength(0)).toBe(0);
    expect(strength(120)).toBeCloseTo(0.75);
    expect(strength(240)).toBeCloseTo(1.5);
    expect(strength(1_440)).toBe(1);
    expect(strength(GLOW_MS)).toBe(1);
    expect(strength(GLOW_MS + 300)).toBeCloseTo(0.5);
    expect(strength(GLOW_MS + 600)).toBe(0);
  });

  it('never jumps from one frame to the next', () => {
    const frames = Array.from({ length: Math.ceil((GLOW_MS + 700) / 16) }, (_, frame) => glowAt(0, 0, frame * 16, false));
    // The steepest part is the rise: 1.5 in 240 ms.
    expect(Math.max(...frames.slice(1).map((now, frame) => Math.abs(now - frames[frame]!)))).toBeLessThanOrEqual(0.1001);
  });

  it('stands still at full strength under reduced motion, and ends with its minute', () => {
    expect([0, 120, GLOW_MS - 1, GLOW_MS].map(afterMs => glowAt(0, 0, afterMs, true))).toEqual([1, 1, 1, 0]);
  });
});

describe('risenWith', () => {
  it('does not let what glowed when first read arrive, nor a glowing dot pulse with each act', () => {
    const first = risenWith(null, markAt(1, 900), 1_000);
    expect(first.get(1)).toBeNull();
    const second = risenWith(first, [...markAt(1, 1_900), ...markAt(2, 1_900)], 2_000);
    expect([...second]).toEqual([[1, null], [2, 2_000]]);
    expect(risenWith(second, markAt(2, 2_900), 3_000).get(2)).toBe(2_000);
  });
});

describe('nextGlowAtMs', () => {
  const [marks, risen] = [markAt(1, 0), new Map([[1, 0]])];

  it('asks for a frame only while a glow rises or goes out', () => {
    expect(nextGlowAtMs(marks, risen, 500, false)).toBe(500);
    expect(nextGlowAtMs(marks, risen, 2_000, false)).toBe(GLOW_MS);
    expect(nextGlowAtMs(marks, risen, GLOW_MS + 10, false)).toBe(GLOW_MS + 10);
    expect(nextGlowAtMs(marks, risen, GLOW_MS + 600, false)).toBeNull();
  });

  it('asks for none under reduced motion but the one that ends the minute', () => {
    expect(nextGlowAtMs(marks, risen, 500, true)).toBe(GLOW_MS);
    expect(nextGlowAtMs(marks, risen, GLOW_MS, true)).toBeNull();
  });
});

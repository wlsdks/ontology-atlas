import { describe, expect, it } from 'vitest';
import { arrivedAt, settled, wordsAt } from './deck';

const STOPS = 8;
const TURNS = Array.from({ length: 701 }, (_, step) => step / 100);

describe('the deck', () => {
  it('never shows the words of two stops at once', () => {
    for (const turn of TURNS) expect(Array.from({ length: STOPS }, (_, stop) => wordsAt(turn, stop)).filter((seen) => seen > 0).length, `at ${turn}`).toBeLessThanOrEqual(1);
  });

  it('comes to rest only on a stop that has wholly come, with its words', () => {
    for (const isForward of [true, false]) for (const turn of TURNS) {
      const rest = settled(turn, isForward);
      const shares = Array.from({ length: STOPS }, (_, stop) => arrivedAt(rest, stop));
      expect(shares.every((share) => share < 1e-9 || share > 1 - 1e-9), `at ${turn}`).toBe(true);
      expect(Math.max(...shares.map((_, stop) => wordsAt(rest, stop))), `at ${turn}`).toBeCloseTo(1);
      expect(Math.abs(rest - turn)).toBeLessThan(0.56);
    }
  });

  it('goes on the way the finger pushed it, and takes back only a touch', () => {
    expect(settled(0.7, true)).toBe(1);
    expect(settled(0.7, false)).toBeCloseTo(0.44);
    expect(settled(0.5, true)).toBeCloseTo(0.44);
    expect(settled(0.98, false)).toBe(1);
  });
});

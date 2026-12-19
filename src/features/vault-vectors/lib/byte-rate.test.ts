import { describe, expect, it } from 'vitest';
import { measureBytes, type ByteSample } from './byte-rate';

const feed = (steps: readonly [number, number | null][]) => {
  let samples: ByteSample[] = [];
  const rates: (number | null)[] = [];
  for (const [at, bytes] of steps) {
    const measured = measureBytes(samples, bytes, at);
    samples = measured.samples;
    rates.push(measured.rate);
  }
  return rates;
};

describe('the download speed the stage shows', () => {
  it('says nothing before three seconds were measured, then bytes per second over them', () => {
    expect(feed([[0, 0], [1000, 4_000_000], [4000, 16_000_000]])).toEqual([null, null, 4_000_000]);
  });

  it('starts over when the count goes back, as a new download does', () => {
    expect(feed([[0, 0], [4000, 16_000_000], [5000, 1_000]])).toEqual([null, 4_000_000, null]);
  });

  it('measures only the newest ten seconds, so a slow start stops counting', () => {
    expect(feed([[0, 0], [10_000, 1_000_000], [20_000, 11_000_000]]).at(-1)).toBe(1_000_000);
  });
});

import { describe, expect, it } from 'vitest';

import { clearPlace } from './clear-place';

describe('clearPlace', () => {
  it('keeps the asked place while nothing stands there', () => {
    expect(clearPlace({ x: 10, y: 10 }, [{ x: 400, y: 10 }])).toEqual({ x: 10, y: 10 });
  });

  it('puts ten documents made in a row at one place under or beside each other, none on another', () => {
    const made: { x: number; y: number }[] = [];
    for (let count = 0; count < 10; count += 1) made.push(clearPlace({ x: 0, y: 0 }, made));
    expect(made[1]).toEqual({ x: 0, y: 88 });
    for (const [index, one] of made.entries())
      for (const other of made.slice(index + 1)) expect(Math.abs(one.x - other.x) >= 200 || Math.abs(one.y - other.y) >= 88).toBe(true);
  });

  it('finds a clear place in the middle of a crowded map', () => {
    const crowd = Array.from({ length: 400 }, (_, index) => ({ x: ((index % 20) - 10) * 60, y: (Math.floor(index / 20) - 10) * 40 }));
    const at = clearPlace({ x: 0, y: 0 }, crowd);
    expect(crowd.every((place) => Math.abs(place.x - at.x) >= 200 || Math.abs(place.y - at.y) >= 88)).toBe(true);
  });
});

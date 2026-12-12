import { describe, expect, it } from 'vitest';

import { loadFraction } from './loop-layout';

describe('session load scale', () => {
  it('puts a session read on the cap scale, clamped', () => {
    expect(loadFraction(16_384, 32_768)).toBe(0.5);
    expect(loadFraction(65_536, 32_768)).toBe(1);
    expect(loadFraction(10, 0)).toBe(1);
  });
});

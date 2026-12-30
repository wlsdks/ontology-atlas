import { describe, expect, it } from 'vitest';
import { printing } from './printing';
import { slipOf } from './slip-lines';

describe('the slip is printed', () => {
  it.each([false, true])('until all of it is out, and is never drawn back in (short stage: %s)', (short) => {
    const slip = slipOf((key) => key, { short, narrow: short });
    const { doneMs, lengthAt } = printing(slip.lines);
    let last = lengthAt(0);
    for (let ms = 0; ms <= doneMs; ms += 10) {
      const length = lengthAt(ms);
      expect(length).toBeGreaterThanOrEqual(last);
      last = length;
    }
    expect(lengthAt(doneMs)).toBeCloseTo(slip.length);
  });
});

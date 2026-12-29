import { describe, expect, it } from 'vitest';

import { turnDuration } from './turn-duration';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

describe('turnDuration', () => {
  it('says nothing under a second: a task that wrote once lasted 0 ms', () => {
    expect(turnDuration(0)).toBeNull();
    expect(turnDuration(999)).toBeNull();
    expect(turnDuration(Number.NaN)).toBeNull();
    expect(turnDuration(-5 * SECOND)).toBeNull();
  });

  it('counts seconds from one second up', () => {
    expect(turnDuration(SECOND)).toEqual({ unit: 'seconds', seconds: 1 });
    expect(turnDuration(45 * SECOND + 900)).toEqual({ unit: 'seconds', seconds: 45 });
  });

  it('keeps the next unit only when it is not zero, at every size', () => {
    expect(turnDuration(2 * MINUTE + 5 * SECOND)).toEqual({ unit: 'minutes', minutes: 2, seconds: 5 });
    expect(turnDuration(2 * MINUTE)).toEqual({ unit: 'minutes', minutes: 2, seconds: 0 });
    expect(turnDuration(HOUR + 5 * MINUTE + 30 * SECOND)).toEqual({ unit: 'hours', hours: 1, minutes: 5 });
    expect(turnDuration(HOUR + 30 * SECOND)).toEqual({ unit: 'hours', hours: 1, minutes: 0 });
  });
});

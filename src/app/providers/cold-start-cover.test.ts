import { describe, expect, it } from 'vitest';

import {
  COLD_START_WAIT_DELAY_MS,
  COLD_START_WAIT_HOLD_MS,
  msUntilCoverLifts,
  msUntilWaitShows,
} from './cold-start-cover';

describe('cold-start cover timing', () => {
  it('names a wait only once the launch has lasted the delay', () => {
    expect(msUntilWaitShows(0)).toBe(COLD_START_WAIT_DELAY_MS);
    expect(msUntilWaitShows(100)).toBe(COLD_START_WAIT_DELAY_MS - 100);
    expect(msUntilWaitShows(COLD_START_WAIT_DELAY_MS + 400)).toBe(0);
  });

  it('lifts at once when no wait was named', () => {
    expect(msUntilCoverLifts(90, null, 180)).toBe(0);
  });

  it('keeps a named wait through its entry and the hold, then lifts', () => {
    const shownAt = 200;
    const entry = 180;
    expect(msUntilCoverLifts(shownAt + 10, shownAt, entry)).toBe(entry + COLD_START_WAIT_HOLD_MS - 10);
    expect(msUntilCoverLifts(shownAt + entry + COLD_START_WAIT_HOLD_MS, shownAt, entry)).toBe(0);
    expect(msUntilCoverLifts(shownAt + 5_000, shownAt, entry)).toBe(0);
  });
});

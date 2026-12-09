import { describe, expect, it } from 'vitest';

import {
  COLD_START_COVER_LIMIT_MS,
  COLD_START_WAIT_DELAY_MS,
  COLD_START_WAIT_HOLD_MS,
  msUntilCoverGivesWay,
  msUntilCoverLifts,
  msUntilWaitShows,
} from './cold-start-cover';

describe('cold-start cover timing', () => {
  it('names a wait only once the folder has been opening for the delay', () => {
    const openingSince = 700;
    expect(msUntilWaitShows(openingSince, openingSince)).toBe(COLD_START_WAIT_DELAY_MS);
    expect(msUntilWaitShows(openingSince + 100, openingSince)).toBe(COLD_START_WAIT_DELAY_MS - 100);
    expect(msUntilWaitShows(openingSince + COLD_START_WAIT_DELAY_MS + 400, openingSince)).toBe(0);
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

  it('gives way at the limit after it took over, but not inside a named wait\'s hold', () => {
    const coverSince = 400;
    expect(msUntilCoverGivesWay(coverSince + 1000, coverSince, null, 180)).toBe(COLD_START_COVER_LIMIT_MS - 1000);
    expect(msUntilCoverGivesWay(coverSince + COLD_START_COVER_LIMIT_MS + 50, coverSince, null, 180)).toBe(0);
    const limitAt = coverSince + COLD_START_COVER_LIMIT_MS;
    expect(msUntilCoverGivesWay(limitAt, coverSince, limitAt - 100, 180)).toBe(180 + COLD_START_WAIT_HOLD_MS - 100);
  });
});

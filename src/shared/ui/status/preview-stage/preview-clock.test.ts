import { describe, expect, it } from 'vitest';

import { ARRIVE_LEAD_MS, BEAT, PREVIEW_SPRING, landedBy, runEnd, runShift } from './preview-clock';

/** Everything a specimen moves runs and is still by then: arrive, assemble, rest. */
const PREVIEW_BUDGET_MS = 2500;
import { SPECIMENS } from './specimens/registry';

const timeline = { end: 1200 };

describe('preview clock', () => {
  it('counts the times that have passed', () => {
    expect(landedBy([100, 200, 300], 199)).toBe(1);
    expect(landedBy([100, 200, 300], 300)).toBe(3);
    expect(landedBy([100, 200], Infinity)).toBe(2);
  });

  it('moves an arrival by the pane crossfade', () => {
    expect(ARRIVE_LEAD_MS).toBe(BEAT.base);
    expect(runShift('arrive')).toBe(BEAT.base);
    expect(runShift('still')).toBe(0);
  });

  it('is still at once when still, and at the end of the arrival plus its lead otherwise', () => {
    expect(runEnd(timeline, 'still')).toBe(0);
    expect(runEnd(timeline, 'arrive')).toBe(1200 + BEAT.base);
  });

  it('lands a spring before it settles', () => {
    for (const spring of Object.values(PREVIEW_SPRING)) {
      expect(spring.landMs).toBeGreaterThan(0);
      expect(spring.landMs).toBeLessThanOrEqual(spring.durationMs);
      expect(spring.easing.startsWith('linear(')).toBe(true);
    }
  });

  it.each(Object.entries(SPECIMENS))('keeps the %s arrival inside the budget', (_, { timeline: scene }) => {
    expect(runEnd(scene, 'arrive')).toBeLessThanOrEqual(PREVIEW_BUDGET_MS);
  });
});

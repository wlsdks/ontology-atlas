import { describe, expect, it } from 'vitest';

import { ARRIVE_LEAD_MS, BEAT, PREVIEW_BUDGET_MS, PREVIEW_SPRING, landedBy, runEnd, runShift } from './preview-clock';
import { SPECIMENS } from './specimens/registry';

const timeline = { end: 1200, replayShift: -400 };

describe('preview clock', () => {
  it('counts the times that have passed', () => {
    expect(landedBy([100, 200, 300], 199)).toBe(1);
    expect(landedBy([100, 200, 300], 300)).toBe(3);
    expect(landedBy([100, 200], Infinity)).toBe(2);
  });

  it('moves an arrival by the pane crossfade and a replay by its shift', () => {
    expect(ARRIVE_LEAD_MS).toBe(BEAT.base);
    expect(runShift(timeline, 'arrive')).toBe(BEAT.base);
    expect(runShift(timeline, 'replay')).toBe(-400);
    expect(runShift(timeline, 'still')).toBe(0);
  });

  it('is still at once when still, and at the end of a run plus its shift otherwise', () => {
    expect(runEnd(timeline, 'still')).toBe(0);
    expect(runEnd(timeline, 'arrive')).toBe(1200 + BEAT.base);
    expect(runEnd(timeline, 'replay')).toBe(800);
  });

  it('lands a spring before it settles and passes halfway before it lands', () => {
    for (const spring of Object.values(PREVIEW_SPRING)) {
      expect(spring.halfMs).toBeGreaterThan(0);
      expect(spring.halfMs).toBeLessThan(spring.landMs);
      expect(spring.landMs).toBeLessThanOrEqual(spring.durationMs);
      expect(spring.easing.startsWith('linear(')).toBe(true);
    }
  });

  it.each(Object.entries(SPECIMENS))('keeps the %s arrival and its replay inside the budget', (_, { timeline: scene }) => {
    expect(runEnd(scene, 'arrive')).toBeLessThanOrEqual(PREVIEW_BUDGET_MS);
    expect(runEnd(scene, 'replay')).toBeLessThanOrEqual(PREVIEW_BUDGET_MS);
    expect(runEnd(scene, 'replay')).toBeGreaterThan(BEAT.fast);
  });
});

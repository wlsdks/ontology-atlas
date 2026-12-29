import { expect, it } from 'vitest';

import { TRAIL_WINDOW_MS } from '@/shared/lib/work-status/signals/step-trail';

import { axisEndMs, laneOf, spanOf, stepsOnAxis } from './activity-strip';
import { stepOf } from './step.fixture';

const END_MS = TRAIL_WINDOW_MS * 2;
const at = (part: number, tookPart: number | null) => stepOf({ startedAtMs: TRAIL_WINDOW_MS * (1 + part), tookMs: tookPart === null ? null : TRAIL_WINDOW_MS * tookPart });

it('lays a step where it began and as long as it took, cut where the axis begins, and up to its end while it runs', () => {
  expect(spanOf(at(0.5, 0.25), END_MS)).toEqual({ from: 0.5, length: 0.25 });
  expect(spanOf(at(-0.5, 0.75), END_MS)).toEqual({ from: 0, length: 0.25 });
  expect(spanOf(at(0.75, null), END_MS)).toEqual({ from: 0.75, length: 0.25 });
  expect(stepsOnAxis([at(0.5, 0.25), at(-0.5, 0.25), at(-0.5, null)], END_MS)).toHaveLength(2);
});

it('ends the axis at a step newer than the clock of the page', () => {
  expect(axisEndMs([stepOf({ startedAtMs: 900, tookMs: null })], 500)).toBe(900);
  expect(axisEndMs([stepOf({ startedAtMs: 100, tookMs: 50 })], 500)).toBe(500);
});

it('puts reading, edits, checks and all other commands in lanes of their own', () => {
  expect([stepOf({ tool: 'Grep', startedAtMs: 0 }), stepOf({ tool: 'Write', startedAtMs: 0 }), stepOf({ kind: 'rustTest', startedAtMs: 0 }), stepOf({ kind: 'build', startedAtMs: 0 })].map(laneOf)).toEqual(['read', 'edit', 'check', 'command']);
});

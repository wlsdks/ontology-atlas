import { describe, expect, it } from 'vitest';

import { FIXTURE_NOW_MS as NOW, sessionOf } from './monitor.fixture';
import type { HeldHand } from '@/shared/lib/work-status/signals/step-trail';
import { stepsKnownFromMs } from './steps-known';

const ago = (seconds: number) => NOW - seconds * 1000;
const FROM = ago(900);
const handsOf = (...hands: [number: number, subagent: number | null, knownSinceMs: number][]): ReadonlyMap<string, HeldHand> =>
  new Map(hands.map(([number, subagent, knownSinceMs]) => [`${300 + number}:${subagent ?? 0}`, { pid: 300 + number, subagent, knownSinceMs, steps: [] }]));

describe('stepsKnownFromMs', () => {
  it('is the latest time a hand of these sessions is known from', () => {
    const hands = handsOf([1, null, ago(600)], [2, null, ago(300)], [3, null, ago(100)]);
    expect(stepsKnownFromMs([sessionOf(1), sessionOf(2)], hands, FROM)).toBe(ago(300));
  });

  it('says nothing for a hand read from its first record or past the window', () => {
    expect(stepsKnownFromMs([sessionOf(1), sessionOf(2)], handsOf([1, null, 0], [2, null, ago(900 - 20)]), FROM)).toBeNull();
  });

  it('misses nothing from before a session began', () => {
    const fresh = sessionOf(1, { startedAtMs: ago(300) });
    expect(stepsKnownFromMs([fresh], handsOf([1, null, ago(290)]), FROM)).toBeNull();
    expect(stepsKnownFromMs([fresh], handsOf([1, null, ago(200)]), FROM)).toBe(ago(200));
  });

  it('counts a subagent whose earlier steps were cut', () => {
    expect(stepsKnownFromMs([sessionOf(1)], handsOf([1, null, 0], [1, 2, ago(120)]), FROM)).toBe(ago(120));
  });
});

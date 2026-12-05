import { describe, expect, it } from 'vitest';

import { stepParts } from './step-parts';

const filled = (step: Parameters<typeof stepParts>[0]) => stepParts(step).map((part) => part.filled);

describe('stepParts', () => {
  it('fills three, two and one of three parts from the left for firm, stated and thin', () => {
    expect(filled('firm')).toEqual([true, true, true]);
    expect(filled('stated')).toEqual([true, true, false]);
    expect(filled('thin')).toEqual([true, false, false]);
  });

  it('gives the three counted steps one height and one top, so only the filling tells them apart', () => {
    for (const step of ['firm', 'stated', 'thin'] as const) {
      expect(new Set(stepParts(step).map((part) => `${part.y}:${part.height}`)).size).toBe(1);
    }
  });

  it('draws accounts that differ as two filled parts set off from each other, a shape no count has', () => {
    const parts = stepParts('differ');
    expect(parts).toHaveLength(2);
    expect(parts.every((part) => part.filled)).toBe(true);
    expect(parts[0]!.y).not.toBe(parts[1]!.y);
  });

  it('keeps every part inside the twelve-unit box', () => {
    for (const step of ['firm', 'stated', 'thin', 'differ'] as const) {
      for (const part of stepParts(step)) {
        expect(part.y).toBeGreaterThanOrEqual(0);
        expect(part.y + part.height).toBeLessThanOrEqual(12);
        expect(part.x + 2).toBeLessThanOrEqual(12);
      }
    }
  });
});

import { describe, expect, it } from 'vitest';

import { nodeFamily, nodeRadius, sizeStep, titleStep } from './node-shape';

const TOKENS = { radius: 13, stepRatio: 1.26 };

describe('a node on the organization map', () => {
  it('grows one step per doubling of the lines that meet it, from none to eight or more', () => {
    expect([0, 1, 2, 3, 4, 7, 8, 15, 40].map(sizeStep)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 3]);
  });

  it('draws the busiest node at least twice as wide as one nothing meets', () => {
    expect(nodeRadius(8, TOKENS) / nodeRadius(0, TOKENS)).toBeGreaterThanOrEqual(2);
    expect(nodeRadius(0, TOKENS)).toBe(nodeRadius(1, TOKENS));
  });

  it('falls into one of three families by its type', () => {
    expect(['unit', 'role', 'work', 'system', 'decision', 'commitment', 'goal'].map((type) => nodeFamily(type as never))).toEqual([
      'who', 'who', 'what', 'what', 'intent', 'intent', 'intent',
    ]);
  });

  it("takes a title step from its type and lines: a unit anchors, the busiest step is next, the rest are quiet", () => {
    expect(titleStep('unit', 0)).toBe('anchor');
    expect(titleStep('unit', 12)).toBe('anchor');
    expect(titleStep('work', 8)).toBe('hub');
    expect(titleStep('work', 7)).toBe('quiet');
    expect(titleStep('role', 0)).toBe('quiet');
  });
});

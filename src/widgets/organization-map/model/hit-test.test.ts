import { describe, expect, it } from 'vitest';

import { documentAt } from './hit-test';
import { nodeRadius, UNIT_HALF_SIDE_RATIO } from './node-shape';
import type { OrganizationMapDocument } from './organization-map-input';

const TOKENS = { radius: 9, radiusGain: 1.6, pickMinPx: 6 };

const at = (slug: string, type: OrganizationMapDocument['type'], degree: number): OrganizationMapDocument => ({
  slug, type, title: slug, x: 0, y: 0, home: null, notKnown: [], pastDue: false, degree,
});

describe('a press on the organization map', () => {
  it('takes a disc one pixel inside its drawn edge and not one pixel outside it', () => {
    const decision = at('decision', 'decision', 4);
    const edge = nodeRadius(4, TOKENS);
    const press = (x: number) => documentAt({ x, y: 0 }, [decision], () => ({ x: 0, y: 0 }), 1, TOKENS);
    expect(press(edge - 1)).toBe('decision');
    expect(press(edge + 1)).toBeNull();
  });

  it('takes a unit square one pixel inside its side and not one pixel outside it', () => {
    const unit = at('unit', 'unit', 9);
    const half = nodeRadius(9, TOKENS) * UNIT_HALF_SIDE_RATIO;
    const press = (y: number) => documentAt({ x: 0, y }, [unit], () => ({ x: 0, y: 0 }), 1, TOKENS);
    expect(press(half - 1)).toBe('unit');
    expect(press(half + 1)).toBeNull();
  });

  it('still takes a mark drawn smaller than the least pick radius when zoomed far out', () => {
    const role = at('role', 'role', 0);
    const scale = 0.2;
    const drawnPx = nodeRadius(0, TOKENS) * scale;
    expect(drawnPx).toBeLessThan(TOKENS.pickMinPx);
    const press = (px: number) => documentAt({ x: px / scale, y: 0 }, [role], () => ({ x: 0, y: 0 }), scale, TOKENS);
    expect(press(TOKENS.pickMinPx - 1)).toBe('role');
    expect(press(TOKENS.pickMinPx + 1)).toBeNull();
  });
});

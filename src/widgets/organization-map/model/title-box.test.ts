import { describe, expect, it } from 'vitest';

import type { OrganizationMapDocument } from './organization-map-input';
import { hubBlockHeight, markRadius, markReach, titleBox, titleSideOf } from './title-box';

const TOKENS = { radius: 14, stepRatio: 1.26, hubRadiusTop: 28, hubRadiusChild: 22 };
const doc = (extra: Partial<OrganizationMapDocument>): OrganizationMapDocument => ({ slug: 's', type: 'role', title: 'T', x: 0, y: 0, home: null, notKnown: [], pastDue: false, degree: 1, ...extra });

describe('the room the layout kept', () => {
  it('draws a hub at least its unit’s size and every other mark by its lines, as the layout measured them', () => {
    expect(markRadius(doc({ type: 'unit', unit: { parent: null, subtree: {} as never, differs: 0, notKnown: 0, pastDue: 0 } }), TOKENS)).toBe(28);
    expect(markRadius(doc({ type: 'unit', unit: { parent: 'p', subtree: {} as never, differs: 0, notKnown: 0, pastDue: 0 } }), TOKENS)).toBe(22);
    expect(markRadius(doc({ degree: 4 }), TOKENS)).toBeCloseTo(14 * 1.26 * 1.26);
    expect(markReach(doc({ pastDue: true }), 14)).toBeCloseTo(14 * 1.15 + 2 + 4.5);
  });

  it('places a title beside its mark five out and on its line, and a hub’s block eight under it, as `title_bounds` does', () => {
    const box = { left: 0, top: 0, right: 0, bottom: 0 };
    expect(titleBox({ x: 100, y: 50 }, 20, 60, 16, 'right', box)).toEqual({ left: 125, right: 185, top: 42, bottom: 58 });
    expect(titleBox({ x: 100, y: 50 }, 20, 60, 16, 'left', box)).toEqual({ left: 15, right: 75, top: 42, bottom: 58 });
    expect(titleBox({ x: 100, y: 50 }, 20, 160, 40, 'below', box)).toEqual({ left: 20, right: 180, top: 78, bottom: 118 });
    expect(hubBlockHeight(doc({ type: 'unit' }))).toBe(21 + 3 + 16);
    expect(titleSideOf(doc({ type: 'unit', titleSide: 'right' }))).toBe('below');
    expect(titleSideOf(doc({ titleSide: 'left' }))).toBe('left');
  });
});

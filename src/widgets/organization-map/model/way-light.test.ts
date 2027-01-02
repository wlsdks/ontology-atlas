import { describe, expect, it } from 'vitest';

import type { OrganizationMapLink } from './organization-map-input';
import { LIGHT_FADE_SECONDS, lightStrength, stepWayLight, travelled, travelSeconds, wayLightOf, wayLinkLit } from './way-light';

const link = (from: string, says: string, to: string): OrganizationMapLink => ({ from, says, to, bases: ['seen'], differs: false });
const LINKS = [link('a', 'in', 'b'), link('c', 'owned_by', 'b'), link('c', 'in', 'd'), link('x', 'in', 'y')];
// Two ways from a to d: a - b - c - d, the second hop running against its link.
const WAY = [
  { from: 'a', to: 'b', says: 'in', forward: true, differs: false },
  { from: 'b', to: 'c', says: 'owned_by', forward: false, differs: false },
  { from: 'c', to: 'd', says: 'in', forward: true, differs: false },
];

describe('the light on the answered ways', () => {
  it('keeps the ways documents and lines, its ends, and nothing else', () => {
    const light = wayLightOf({ ends: ['a', 'd'], ways: [WAY] }, LINKS);
    expect([...light.documents].sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(light.ends).toEqual(['a', 'd']);
    expect(light.links).toEqual(LINKS.slice(0, 3));
    expect(light.linkHop.get(LINKS[1])).toBe(1);
    // No way: the ends and the nearest documents keep their ink; no line is lit and no light travels.
    const none = wayLightOf({ ends: ['a', 'y'], ways: [], nearest: ['b', 'x'] }, LINKS);
    expect([...none.documents].sort()).toEqual(['a', 'b', 'x', 'y']);
    expect(none.links).toEqual([]);
    expect(stepWayLight(none, 1 / 60, false)).toBe(false);
    expect(lightStrength(none)).toBe(0);
  });

  it('lights each hop as the light crosses it, in order, then rests and lets the loop sleep', () => {
    const light = wayLightOf({ ends: ['a', 'd'], ways: [WAY] }, LINKS);
    let frames = 0;
    let previous = [0, 0, 0];
    while (stepWayLight(light, 1 / 60, false)) {
      frames += 1;
      const lit = LINKS.slice(0, 3).map((each) => wayLinkLit(light, each));
      // A later hop is never more lit than an earlier one, and none goes back.
      expect(lit[1]).toBeLessThanOrEqual(lit[0]);
      expect(lit[2]).toBeLessThanOrEqual(lit[1]);
      lit.forEach((value, index) => expect(value).toBeGreaterThanOrEqual(previous[index]));
      previous = lit;
    }
    expect(frames).toBeGreaterThan(0);
    expect(light.clock).toBeCloseTo(travelSeconds(3) + LIGHT_FADE_SECONDS);
    expect(travelled(light)).toBe(3);
    expect(lightStrength(light)).toBe(0);
    expect(LINKS.map((each) => wayLinkLit(light, each))).toEqual([1, 1, 1, 0]);
  });

  it('under reduced motion lights every hop at once and draws no light', () => {
    const light = wayLightOf({ ends: ['a', 'd'], ways: [WAY] }, LINKS);
    expect(stepWayLight(light, 1 / 60, true)).toBe(false);
    expect(LINKS.slice(0, 3).map((each) => wayLinkLit(light, each))).toEqual([1, 1, 1]);
    expect(lightStrength(light)).toBe(0);
  });
});

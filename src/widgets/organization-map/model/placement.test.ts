import { describe, expect, it } from 'vitest';

import type { OrganizationMapDocument } from './organization-map-input';
import { finitePositions, placeDocuments, placementChanged } from './placement';

const doc = (slug: string, x: number, y: number): OrganizationMapDocument => ({
  slug, type: 'role', title: slug, x, y, home: null, notKnown: [], pastDue: false, degree: 1,
});

describe('placing documents on the organization map', () => {
  it('moves no document already shown when a new one arrives, even if the layout answers it elsewhere', () => {
    const shown = placeDocuments(new Map(), [doc('a', 0, 0), doc('b', 50, 0)]);
    shown.set('b', { x: 70, y: 20 });
    const next = placeDocuments(shown, [doc('a', 5, 5), doc('b', 50, 0), doc('c', 100, 0)]);
    expect(next.get('a')).toEqual({ x: 0, y: 0 });
    expect(next.get('b')).toEqual({ x: 70, y: 20 });
    expect(next.get('c')).toEqual({ x: 100, y: 0 });
    expect(placementChanged(shown, next)).toBe(true);
    expect(placementChanged(next, placeDocuments(next, [doc('a', 0, 0), doc('b', 0, 0), doc('c', 0, 0)]))).toBe(false);
  });

  it('reports only finite places as held', () => {
    const places = new Map([['a', { x: 1, y: 2 }], ['b', { x: Number.NaN, y: 0 }], ['c', { x: 0, y: Number.POSITIVE_INFINITY }]]);
    expect(finitePositions(places)).toEqual([{ slug: 'a', x: 1, y: 2 }]);
  });
});

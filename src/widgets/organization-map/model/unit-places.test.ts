import { describe, expect, it } from 'vitest';

import type { OrganizationMapDocument, OrganizationMapLink } from './organization-map-input';
import { captionParts, familyHues, isFaintLine } from './unit-places';

const subtree = { unit: 1, role: 3, system: 0, work: 2, decision: 1, commitment: 0, goal: 0 };

describe('a unit as a place', () => {
  it('captions the counts by type that are not zero in the list’s order, the total, and only the signals that are not zero', () => {
    expect(captionParts({ parent: null, subtree, differs: 2, notKnown: 0, pastDue: 1 })).toEqual({
      counts: [{ type: 'unit', count: 1 }, { type: 'role', count: 3 }, { type: 'work', count: 2 }, { type: 'decision', count: 1 }],
      total: 7,
      signals: [{ kind: 'differs', count: 2 }, { kind: 'pastDue', count: 1 }],
    });
    expect(captionParts({ parent: null, subtree, differs: 0, notKnown: 0, pastDue: 0 }).signals).toEqual([]);
  });

  it('draws a line faint between two families or to a document in none, never one inside a family or one whose accounts differ', () => {
    const family: Record<string, string | null> = { lead: 'claims', team: 'claims', ledger: 'finance', loose: null };
    const link = (from: string, to: string, differs = false): OrganizationMapLink => ({ from, to, says: 'uses', bases: ['said'], differs });
    const familyOf = (slug: string) => family[slug];
    expect(isFaintLine(link('lead', 'team'), familyOf)).toBe(false);
    expect(isFaintLine(link('lead', 'ledger'), familyOf)).toBe(true);
    expect(isFaintLine(link('loose', 'team'), familyOf)).toBe(true);
    expect(isFaintLine(link('lead', 'ledger', true), familyOf)).toBe(false);
  });

  it('gives each family a hue in its top unit’s slug order, round the ramp', () => {
    const unit = (slug: string, family: string | null): OrganizationMapDocument => ({ slug, type: 'unit', title: slug, x: 0, y: 0, home: slug, notKnown: [], pastDue: false, degree: 0, family });
    const hues = familyHues([unit('c', 'c'), unit('a', 'a'), unit('b', 'a'), unit('d', 'd'), unit('e', 'e'), unit('f', 'f')], 4);
    expect([...hues]).toEqual([['a', 0], ['c', 1], ['d', 2], ['e', 3], ['f', 0]]);
  });
});

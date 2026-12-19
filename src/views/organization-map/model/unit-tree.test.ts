import { describe, expect, it } from 'vitest';

import type { OrganizationMapDocument } from '@/widgets/organization-map';

import { unitTree } from './unit-tree';

const counts = (role: number) => ({ unit: 0, role, system: 0, work: 0, decision: 0, commitment: 0, goal: 0 });
const unit = (slug: string, title: string, parent: string | null, role: number, family: string): OrganizationMapDocument => ({
  slug, type: 'unit', title, x: 0, y: 0, home: slug, notKnown: [], pastDue: false, degree: 0, family,
  unit: { parent, subtree: counts(role), differs: 0, notKnown: 0, pastDue: 0 },
});

describe('the units as a short tree', () => {
  it('lists each top-level unit by title with its children under it, each with what its subtree holds and its family’s hue', () => {
    const rows = unitTree([
      unit('u/ops', 'Operations', null, 2, 'u/ops'),
      unit('u/claims', 'Claims', 'u/cx', 3, 'u/cx'),
      unit('u/cx', 'Customer', null, 5, 'u/cx'),
      unit('u/billing', 'Billing', 'u/cx', 1, 'u/cx'),
      { slug: 'r/lead', type: 'role', title: 'Lead', x: 0, y: 0, home: 'u/claims', notKnown: [], pastDue: false, degree: 1, family: 'u/cx' },
    ], 'en');
    expect(rows.map((row) => [row.title, row.depth, row.count, row.hue])).toEqual([
      ['Customer', 0, 5, 0],
      ['Billing', 1, 1, 0],
      ['Claims', 1, 3, 0],
      ['Operations', 0, 2, 1],
    ]);
  });

  it('lists units whose parents loop once each, the first by title at the top', () => {
    const rows = unitTree([unit('b', 'B', 'a', 0, 'b'), unit('a', 'A', 'b', 0, 'a')], 'en');
    expect(rows.map((row) => [row.slug, row.depth])).toEqual([['a', 0], ['b', 1]]);
  });
});

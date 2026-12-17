import { describe, expect, it } from 'vitest';

import { eligibleRelationTargets } from './meaning-edit-relations';

describe('eligible relation targets', () => {
  const candidates = [
    { id: 'domain:billing', slug: 'domains/billing', kind: 'domain', names: ['청구', 'Billing'] },
    { id: 'capability:refund', slug: 'capabilities/refund', kind: 'capability', names: ['환불', 'Refund'] },
    { id: 'capability:pay', slug: 'capabilities/pay', kind: 'capability', names: ['결제', 'Payment'] },
    { id: 'element:ledger', slug: 'elements/ledger', kind: 'element', names: ['원장', 'Ledger'] },
  ];
  const source = { id: 'capability:pay', kind: 'capability' };

  it('finds a target by its name in either language and never the source itself', () => {
    expect(eligibleRelationTargets(source, candidates, 'dependsOn', 'refund').map((c) => c.id)).toEqual([
      'capability:refund',
    ]);
    expect(eligibleRelationTargets(source, candidates, 'dependsOn', '환불').map((c) => c.id)).toEqual([
      'capability:refund',
    ]);
    expect(eligibleRelationTargets(source, candidates, 'dependsOn', '').map((c) => c.id)).not.toContain(
      'capability:pay',
    );
  });

  it('offers only kinds the relation type can join', () => {
    expect(eligibleRelationTargets(source, candidates, 'contains', '').map((c) => c.id)).toEqual(['element:ledger']);
    expect(eligibleRelationTargets(source, candidates, 'isA', '').map((c) => c.id)).toEqual(['capability:refund']);
  });
});

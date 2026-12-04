import { describe, expect, it } from 'vitest';

import { joinableTypes, relationOptions, type RelationTable } from './relation-options';

/** Three rows of the shape's table, as `organization_relation_choices` answers them. */
const TABLE: RelationTable = new Map([
  ['role>role', ['reports_to']],
  ['system>role', ['owned_by', 'access_granted_by']],
  ['work>role', ['done_by']],
]);

describe('the relations offered between two documents', () => {
  it('offers both ways where both are allowed, the picked document saying it first', () => {
    const options = relationOptions({ slug: 'lead', type: 'role' }, { slug: 'agent', type: 'role' }, TABLE);
    expect(options).toEqual([
      { from: 'lead', says: 'reports_to', to: 'agent' },
      { from: 'agent', says: 'reports_to', to: 'lead' },
    ]);
  });

  it('offers only the other way when the picked type allows none toward the target', () => {
    const options = relationOptions({ slug: 'lead', type: 'role' }, { slug: 'ledger', type: 'system' }, TABLE);
    expect(options).toEqual([
      { from: 'ledger', says: 'owned_by', to: 'lead' },
      { from: 'ledger', says: 'access_granted_by', to: 'lead' },
    ]);
    expect(relationOptions({ slug: 'ledger', type: 'system' }, { slug: 'refunds', type: 'work' }, TABLE)).toEqual([]);
  });

  it('keeps at full ink the types a relation can join either way, and no other', () => {
    expect([...joinableTypes('role', TABLE)].sort()).toEqual(['role', 'system', 'work']);
    expect([...joinableTypes('system', TABLE)]).toEqual(['role']);
    expect([...joinableTypes('goal', TABLE)]).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';

import type { VaultDoc } from '@/entities/docs-vault';
import type { LibraryCollectionItem } from '@/entities/library-collection';
import { firstScopeDoor, memberRows } from './saved-scope';

const KEPT = '11111111-1111-4111-8111-111111111111';
const DELETED = '22222222-2222-4222-8222-222222222222';

const document = (kind: string, uid = KEPT) => ({ slug: `${kind}/a`, title: 'A', frontmatter: { kind, uid } }) as unknown as VaultDoc;
const concept = (uid: string): LibraryCollectionItem => ({
  id: uid, folderId: null, order: 0, label: uid, target: { kind: 'ontology', uid, lastKnownPath: 'capabilities/a' },
});

describe('a saved scope', () => {
  it('keeps a row for a deleted concept, marked missing', () => {
    const rows = memberRows([concept(DELETED), concept(KEPT)], [document('capability')]);
    expect(rows).toMatchObject([
      { kind: 'ontology', resolution: { status: 'unresolved', reason: 'missing', item: { label: DELETED } } },
      { kind: 'ontology', resolution: { status: 'resolved' } },
    ]);
  });

  it('starts in the map only when the folder holds a concept to pick', () => {
    expect(firstScopeDoor([])).toBe('add-concepts');
    expect(firstScopeDoor([document('project'), document('document')])).toBe('add-concepts');
    expect(firstScopeDoor([document('project'), document('capability')])).toBe('map');
  });
});

import { describe, expect, it } from 'vitest';

import { DESTINATION_IDS, destinationsForVaultShape, landingForVaultShape } from './destinations';

const shape = (parts: { map?: boolean; wiki?: boolean; organization?: boolean; organizationDocuments?: boolean }) => ({
  map: false,
  wiki: false,
  organization: false,
  ...parts,
});
const ORGANIZATION_ONLY = new Set(['today', 'organizationMap', 'flow', 'organization', 'measures', 'deliverables']);
const CODEBASE_RAIL = DESTINATION_IDS.filter((id) => !ORGANIZATION_ONLY.has(id));

describe('destinationsForVaultShape', () => {
  it('hides the map group for a wiki without a map while keeping the standalone destinations', () => {
    expect([...destinationsForVaultShape(shape({ wiki: true }))].sort()).toEqual(
      ['agents', 'automations', 'git', 'library'].sort(),
    );
  });

  it('draws the codebase rail, never Today, Organization, its Map, Measures or Deliverables, for both, a map alone, an empty folder, and no folder', () => {
    for (const parts of [shape({ map: true, wiki: true }), shape({ map: true }), shape({}), null]) {
      expect([...destinationsForVaultShape(parts)]).toEqual(CODEBASE_RAIL);
    }
  });

  it('draws the organization rail, Today first, in its order and with no Wiki, for an organization folder with or without a wiki', () => {
    for (const parts of [shape({ organization: true }), shape({ organization: true, wiki: true })]) {
      expect([...destinationsForVaultShape(parts)]).toEqual(['today', 'organizationMap', 'flow', 'organization', 'measures', 'deliverables', 'automations', 'agents', 'git']);
    }
  });

  it('keeps the codebase rail unchanged when a codebase folder also holds organization documents', () => {
    expect([...destinationsForVaultShape(shape({ map: true, organization: true }))]).toEqual(CODEBASE_RAIL);
  });
});

describe('landingForVaultShape', () => {
  it('sends an organization folder with documents to Today, an empty one to Organization, a wiki to the Wiki, and keeps the map otherwise', () => {
    expect(landingForVaultShape(shape({ organization: true, organizationDocuments: true }))).toBe('today');
    expect(landingForVaultShape(shape({ organization: true }))).toBe('organization');
    expect(landingForVaultShape(shape({ organization: true, wiki: true }))).toBe('organization');
    expect(landingForVaultShape(shape({ wiki: true }))).toBe('library');
    expect(landingForVaultShape(shape({ map: true, organization: true }))).toBeNull();
    expect(landingForVaultShape(shape({ map: true, wiki: true }))).toBeNull();
    expect(landingForVaultShape(shape({}))).toBeNull();
    expect(landingForVaultShape(null)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';

import {
  DESTINATION_IDS,
  destinationsForVaultShape,
  FOLDER_OPTIONAL_DESTINATIONS,
  FOLDER_OPTIONAL_RAIL_DESTINATIONS,
  landingForVaultShape,
  railDestinationsForVaultShape,
} from './destinations';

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

describe('railDestinationsForVaultShape', () => {
  it('drops Automations from the codebase rail and keeps Workshop, for both, a map alone, an empty folder, no folder, and a codebase folder with organization documents', () => {
    const rail = CODEBASE_RAIL.filter((id) => id !== 'automations');
    expect(rail).toContain('workStatus');
    for (const parts of [shape({ map: true, wiki: true }), shape({ map: true }), shape({}), shape({ map: true, organization: true }), null, undefined]) {
      expect([...railDestinationsForVaultShape(parts)]).toEqual(rail);
    }
  });

  it('draws the Automations tile on the codebase rail while a scheduled run is going or unread, in its usual place', () => {
    const busy = railDestinationsForVaultShape(shape({ map: true }), new Set(['automations']));
    expect([...busy]).toEqual(CODEBASE_RAIL);
  });

  it('keeps the wiki and organization rails as the folder earns them, Automations included', () => {
    for (const parts of [shape({ wiki: true }), shape({ organization: true }), shape({ organization: true, wiki: true })]) {
      expect([...railDestinationsForVaultShape(parts)]).toEqual([...destinationsForVaultShape(parts)]);
    }
  });

  it('leaves Automations to its key: the destinations keep it while the rail drops it', () => {
    const keys = destinationsForVaultShape(shape({ map: true }));
    expect(keys.has('automations')).toBe(true);
    expect(railDestinationsForVaultShape(shape({ map: true })).has('automations')).toBe(false);
  });
});

describe('FOLDER_OPTIONAL_RAIL_DESTINATIONS', () => {
  it('draws Library, Agents, Changes and Workshop without a folder', () => {
    expect([...FOLDER_OPTIONAL_RAIL_DESTINATIONS]).toEqual(['library', 'agents', 'changes', 'workStatus']);
    expect(FOLDER_OPTIONAL_DESTINATIONS.has('workStatus')).toBe(true);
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

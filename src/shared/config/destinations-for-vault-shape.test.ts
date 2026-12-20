import { describe, expect, it } from 'vitest';

import {
  DESTINATION_ADDRESS,
  DESTINATION_BY_KEY,
  DESTINATION_IDS,
  RAIL_ORDER,
  destinationsForVaultShape,
  FOLDER_OPTIONAL_DESTINATIONS,
  FOLDER_OPTIONAL_RAIL_DESTINATIONS,
  landingForVaultShape,
  railDestinationsForVaultShape,
  railGroupStarts,
  setupLivesInHarness,
  type DestinationId,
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

/** The tiles in the order the rail draws them, a `|` where a gap opens. */
function drawn(ids: ReadonlySet<DestinationId>): string {
  const ordered = RAIL_ORDER.filter((id) => ids.has(id));
  const gaps = railGroupStarts(ordered);
  return ordered.map((id, index) => (gaps.has(index) ? `| ${id}` : id)).join(' ');
}

describe('railDestinationsForVaultShape', () => {
  it('draws Map, Harness, Domains, Wiki, then Agents, Review, Git, with no For you or setup Agents tile, for both, a map alone, an empty folder, no folder, and a codebase folder with organization documents', () => {
    for (const parts of [shape({ map: true, wiki: true }), shape({ map: true }), shape({}), shape({ map: true, organization: true }), null, undefined]) {
      expect(drawn(railDestinationsForVaultShape(parts))).toBe('map architecture projects library | workStatus changes git');
    }
  });

  it('draws the Automations tile on the codebase rail while a scheduled run is going or unread, last, and never For you or Agents for a busy id', () => {
    const busy = railDestinationsForVaultShape(shape({ map: true }), new Set<DestinationId>(['automations', 'forYou', 'agents']));
    expect(drawn(busy)).toBe('map architecture projects library | workStatus changes git | automations');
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
  it('draws Wiki, then Agents and Review without a folder; the setup Agents page keeps its key', () => {
    expect(drawn(FOLDER_OPTIONAL_RAIL_DESTINATIONS)).toBe('library | workStatus changes');
    expect(FOLDER_OPTIONAL_DESTINATIONS.has('agents')).toBe(true);
  });
});

describe('the For you and Agents keys', () => {
  it('opens Agents with Needs input in view on G Y, and the Agents address on G A', () => {
    expect(DESTINATION_ADDRESS[DESTINATION_BY_KEY.y!]).toEqual({ to: '/$locale/work-status/', hash: 'needs-input' });
    expect(DESTINATION_ADDRESS[DESTINATION_BY_KEY.a!]).toEqual({ to: '/$locale/agents/' });
  });
});

describe('setupLivesInHarness', () => {
  it('puts agent setup in Harness for a codebase folder and an empty one, never without a folder or for a wiki or organization folder', () => {
    expect(setupLivesInHarness(shape({ map: true }))).toBe(true);
    expect(setupLivesInHarness(shape({ map: true, wiki: true }))).toBe(true);
    expect(setupLivesInHarness(shape({ map: true, organization: true }))).toBe(true);
    expect(setupLivesInHarness(shape({}))).toBe(true);
    expect(setupLivesInHarness(shape({ wiki: true }))).toBe(false);
    expect(setupLivesInHarness(shape({ organization: true }))).toBe(false);
    expect(setupLivesInHarness(null)).toBe(false);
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

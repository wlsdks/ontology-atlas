import { describe, expect, it } from 'vitest';

import {
  DESTINATION_ADDRESS,
  DESTINATION_BY_KEY,
  DESTINATION_IDS,
  RAIL_ORDER,
  destinationsForVaultShape,
  FOLDER_OPTIONAL_RAIL_DESTINATIONS,
  landingForVaultShape,
  EXAMPLE_DESTINATIONS,
  EXAMPLE_RAIL_DESTINATIONS,
  railDestinationsForVaultShape,
  railGroupStarts,
  type DestinationId,
} from './destinations';

const shape = (parts: { map?: boolean; wiki?: boolean; organization?: boolean; organizationDocuments?: boolean; sources?: boolean }) => ({
  map: false,
  wiki: false,
  organization: false,
  ...parts,
});
const ORGANIZATION_ONLY = new Set(['teach', 'today', 'organizationMap', 'flow', 'organization', 'measures', 'deliverables']);
const CODEBASE_RAIL = DESTINATION_IDS.filter((id) => !ORGANIZATION_ONLY.has(id));

describe('destinationsForVaultShape', () => {
  it('keeps the map, where the first one is made, for a wiki without a map, and hides what only a map fills', () => {
    expect([...destinationsForVaultShape(shape({ wiki: true }))].sort()).toEqual(
      ['agents', 'atlasHand', 'automations', 'git', 'library', 'map', 'thisComputer'].sort(),
    );
  });

  it('gives a folder of documents the wiki rail before its first page is written, so that page moves no tile', () => {
    const before = shape({ sources: true });
    const after = shape({ sources: true, wiki: true });
    expect([...destinationsForVaultShape(before)]).toEqual([...destinationsForVaultShape(after)]);
    expect([...railDestinationsForVaultShape(before)]).toEqual([...railDestinationsForVaultShape(after)]);
    expect(landingForVaultShape(before)).toBe('library');
    expect([...destinationsForVaultShape(shape({ sources: true, map: true }))]).toEqual(CODEBASE_RAIL);
    expect(destinationsForVaultShape(shape({ sources: true, organization: true })).has('today')).toBe(true);
  });

  it('draws the codebase rail, never Teach the AI, Today, Organization, its Map, Measures or Deliverables, for both, a map alone, an empty folder, and no folder', () => {
    for (const parts of [shape({ map: true, wiki: true }), shape({ map: true }), shape({}), null]) {
      expect([...destinationsForVaultShape(parts)]).toEqual(CODEBASE_RAIL);
    }
  });

  it('draws the organization destinations, Teach the AI first, in its order and with no Wiki, for an organization folder with or without a wiki', () => {
    for (const parts of [shape({ organization: true }), shape({ organization: true, wiki: true })]) {
      expect([...destinationsForVaultShape(parts)]).toEqual(['teach', 'today', 'organizationMap', 'flow', 'organization', 'measures', 'deliverables', 'automations', 'agents', 'atlasHand', 'thisComputer', 'git']);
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
  it('draws Map, Harness, Wiki, then Needs you, the board, Tickets, Review, Git, then Agents, Atlas Hand and This computer, then My constellation, for both, a map alone, an empty folder, no folder, and a codebase folder with organization documents', () => {
    for (const parts of [shape({ map: true, wiki: true }), shape({ map: true }), shape({}), shape({ map: true, organization: true }), null, undefined]) {
      expect(drawn(railDestinationsForVaultShape(parts))).toBe('map architecture library | forYou workStatus tickets changes git | agents atlasHand thisComputer | myConstellation');
    }
  });

  it('draws the Automations tile on the codebase rail while a scheduled run is going or unread, last of what is set up', () => {
    const busy = railDestinationsForVaultShape(shape({ map: true }), new Set<DestinationId>(['automations']));
    expect(drawn(busy)).toBe('map architecture library | forYou workStatus tickets changes git | agents atlasHand thisComputer automations | myConstellation');
  });

  it('keeps the wiki rail with its Automations, and leaves them, which do not run there, to the key of an organization folder', () => {
    expect([...railDestinationsForVaultShape(shape({ wiki: true }))]).toEqual([...destinationsForVaultShape(shape({ wiki: true }))]);
    for (const parts of [shape({ organization: true, organizationDocuments: true }), shape({ organization: true, organizationDocuments: true, wiki: true })]) {
      expect([...railDestinationsForVaultShape(parts), 'automations'].sort()).toEqual([...destinationsForVaultShape(parts)].sort());
    }
    expect(drawn(railDestinationsForVaultShape(shape({ organization: true, organizationDocuments: true })))).toBe(
      'teach today organizationMap flow organization measures deliverables | git agents atlasHand thisComputer',
    );
  });

  it('draws Teach the AI, Organization, Git, Agents, Atlas Hand and This computer until an organization folder holds a typed document, and keeps every key', () => {
    for (const parts of [shape({ organization: true }), shape({ organization: true, organizationDocuments: false, wiki: true })]) {
      expect(drawn(railDestinationsForVaultShape(parts))).toBe('teach organization | git agents atlasHand thisComputer');
      expect([...destinationsForVaultShape(parts)]).toEqual([...destinationsForVaultShape(shape({ organization: true, organizationDocuments: true }))]);
    }
  });

  it('draws the Automations tile of an organization folder with no typed document while a run is going or unread', () => {
    const busy = railDestinationsForVaultShape(shape({ organization: true }), new Set<DestinationId>(['automations']));
    expect(drawn(busy)).toBe('teach organization | git agents atlasHand thisComputer automations');
  });

  it('keeps the gap before My constellation where Agents stands alone, as without Atlas Hand', () => {
    const withoutHand = new Set([...railDestinationsForVaultShape(shape({ map: true }))].filter((id) => id !== 'atlasHand'));
    expect(drawn(withoutHand)).toBe('map architecture library | forYou workStatus tickets changes git | agents thisComputer | myConstellation');
  });

  it('leaves Automations to its key: the destinations keep it while the rail drops it', () => {
    const keys = destinationsForVaultShape(shape({ map: true }));
    expect(keys.has('automations')).toBe(true);
    expect(railDestinationsForVaultShape(shape({ map: true })).has('automations')).toBe(false);
  });

  it('leaves Domains to its key and the View menu, in a folder of code and in the example', () => {
    expect(destinationsForVaultShape(shape({ map: true })).has('projects')).toBe(true);
    expect(EXAMPLE_DESTINATIONS.has('projects')).toBe(true);
    expect(drawn(EXAMPLE_RAIL_DESTINATIONS)).toBe('map | changes');
  });
});

describe('FOLDER_OPTIONAL_RAIL_DESTINATIONS', () => {
  it('draws Wiki, then the board and Review, then Agents, Atlas Hand and This computer without a folder', () => {
    expect(drawn(FOLDER_OPTIONAL_RAIL_DESTINATIONS)).toBe('library | workStatus changes | agents atlasHand thisComputer');
  });
});

describe('the Teach the AI, Needs you and Agents keys', () => {
  it('opens Teach the AI on G H', () => {
    expect(DESTINATION_ADDRESS[DESTINATION_BY_KEY.h!]).toEqual({ to: '/$locale/teach/' });
  });

  it('opens Needs you on G Y, and the Agents address on G A', () => {
    expect(DESTINATION_ADDRESS[DESTINATION_BY_KEY.y!]).toEqual({ to: '/$locale/for-you/' });
    expect(DESTINATION_ADDRESS[DESTINATION_BY_KEY.a!]).toEqual({ to: '/$locale/agents/' });
  });
});

describe('landingForVaultShape', () => {
  it('sends an organization folder with documents to Today, one without to Teach the AI, a wiki to the Wiki, and keeps the map otherwise', () => {
    expect(landingForVaultShape(shape({ organization: true, organizationDocuments: true }))).toBe('today');
    expect(landingForVaultShape(shape({ organization: true }))).toBe('teach');
    expect(landingForVaultShape(shape({ organization: true, wiki: true }))).toBe('teach');
    expect(landingForVaultShape(shape({ wiki: true }))).toBe('library');
    expect(landingForVaultShape(shape({ map: true, organization: true }))).toBeNull();
    expect(landingForVaultShape(shape({ map: true, wiki: true }))).toBeNull();
    expect(landingForVaultShape(shape({}))).toBeNull();
    expect(landingForVaultShape(null)).toBeNull();
  });
});

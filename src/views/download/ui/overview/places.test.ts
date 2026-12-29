import { describe, expect, it } from 'vitest';
import { RAIL_ORDER, railDestinationsForVaultShape } from '@/shared/config/destinations';
import en from '@/messages/en/overview.json';
import { PLACE_IDS } from './places';

describe('the places of the overview', () => {
  it('are every tile the app has for a codebase folder, in its order, and the twelve the headline says', () => {
    const tiles = railDestinationsForVaultShape(null);
    expect(PLACE_IDS).toEqual(RAIL_ORDER.filter((id) => tiles.has(id)));
    expect(PLACE_IDS).toHaveLength(12);
    expect(en.places.head).toContain('twelve');
  });
});

import { describe, expect, it } from 'vitest';

import { textOfAddress } from '@/shared/lib/navigation/app-address';
import { librarySearch } from '@/shared/lib/navigation/screen-searches';
import { parseSearch } from '@/shared/lib/navigation/atlas-search';

import { retiredLibraryTabTarget } from './retired-library-tab';

// The router lays the validated keys over the raw query, so a key another screen owns survives.
const routeSearch = (query: string) => {
  const raw = parseSearch(query);
  return { ...raw, ...librarySearch(raw) };
};

const at = (query: string, hash = '') => {
  const target = retiredLibraryTabTarget(routeSearch(query), hash);
  return target ? textOfAddress(target) : null;
};

describe('the retired Wiki tabs', () => {
  it("opens the map's Documents view for the old Ontology tab, keeping the open document and its section", () => {
    expect(at('tab=ontology')).toBe('/docs/');
    expect(at('tab=ontology&slug=capabilities/checkout&via=topology:capability:checkout', 'includes')).toBe(
      '/docs/?slug=capabilities%2Fcheckout&via=topology%3Acapability%3Acheckout#includes',
    );
  });

  it("opens the saved concept sets in the map's Documents view for the old sets links", () => {
    expect(at('tab=ontology&ontologyView=sets')).toBe('/docs/?ontologyView=sets');
    expect(at('tab=collections&constellation=abc', 'saved-review')).toBe('/docs/?constellation=abc&ontologyView=sets#saved-review');
  });

  it('keeps the check history redirect and leaves the Wiki itself in place', () => {
    expect(at('tab=rounds&round=r1')).toBe('/automations/?kind=documents&round=r1');
    expect(at('tab=wiki')).toBeNull();
    expect(at('tab=sources')).toBeNull();
    expect(at('')).toBeNull();
  });
});

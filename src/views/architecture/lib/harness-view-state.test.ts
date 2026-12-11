import { parseSearch, stringifySearch } from '@/shared/lib/navigation/atlas-search';
import { harnessSearch } from '@/shared/lib/navigation/screen-searches';
import { describe, expect, it } from 'vitest';

import { resolveAddressView, withHarnessView } from './harness-view-state';

/** The query as the router hands it to the screen: the raw keys with the route's typed ones laid over them. */
const query = (text: string) => {
  const raw = parseSearch(text);
  return { ...raw, ...harnessSearch(raw) };
};

describe('resolveAddressView', () => {
  it('reads each view, and the overview for an unknown or missing value', () => {
    expect(resolveAddressView(query('view=overview'))).toBe('overview');
    expect(resolveAddressView(query('view=architecture'))).toBe('architecture');
    expect(resolveAddressView(query('view=improve'))).toBe('improve');
    expect(resolveAddressView(query('view=not-a-view'))).toBe('overview');
    // A name every object inherits is not a retired view.
    expect(resolveAddressView(query('view=constructor'))).toBe('overview');
  });

  it('sends every retired address to the overview, and writes it back as the overview', () => {
    for (const retired of ['sensors', 'structure', 'coverage', 'guides']) {
      expect(resolveAddressView(query(`view=${retired}`))).toBe('overview');
      expect(stringifySearch(query(`view=${retired}&guides=off`))).toBe('?view=overview&guides=off');
    }
  });

  it('reads the blueprint out of an address that carries only its own parameters', () => {
    /* Deep links from before the overview became the default carry `?role=` without `?view=`. */
    expect(resolveAddressView(query('role=views'))).toBe('architecture');
    expect(resolveAddressView(query('stage=plan'))).toBe('architecture');
  });

  it('lets an explicit view win over that reading', () => {
    expect(resolveAddressView(query('view=overview&role=views'))).toBe('overview');
  });

  it('opens the arrival view for a plain address or none at all', () => {
    expect(resolveAddressView(query(''))).toBe('overview');
    expect(resolveAddressView(query('focus=main'))).toBe('overview');
  });
});

describe('withHarnessView', () => {
  it('leaves the default view at the plain address a person copies', () => {
    expect(stringifySearch(withHarnessView(query(''), 'overview'))).toBe('');
  });

  it('names the other views in the query, keeping every other parameter', () => {
    expect(stringifySearch(withHarnessView(query('role=views&guides=off'), 'architecture'))).toBe(
      '?role=views&guides=off&view=architecture',
    );
    expect(stringifySearch(withHarnessView(query('view=architecture&role=views'), 'overview'))).toBe('?role=views');
  });
});

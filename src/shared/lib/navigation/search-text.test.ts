import { describe, expect, it } from 'vitest';

import { parseSearch, stringifySearch } from './atlas-search';
import { anyText, oneOf, oneOfOrRetired, screenSearch } from './search-text';

const validate = screenSearch({
  tab: oneOf(['agents', 'mcp']),
  view: oneOfOrRetired(['overview', 'architecture'], { coverage: 'overview' }),
  role: anyText,
});

/** The query a screen reads, as the router builds it: the raw keys with the route's typed ones laid over them. */
function routerSearch(query: string) {
  const raw = parseSearch(query);
  return { ...raw, ...validate(raw) };
}

describe('screenSearch', () => {
  it('reads a known value as itself and anything else as absent', () => {
    expect(validate({ tab: 'mcp', view: 'architecture', role: 'views' })).toEqual({ tab: 'mcp', view: 'architecture', role: 'views' });
    expect(validate({ tab: 'connectors', view: 'flat', role: 3 })).toEqual({ tab: undefined, view: undefined, role: undefined });
  });

  it('takes the first of a key written twice', () => {
    expect(validate({ tab: ['mcp', 'agents'] }).tab).toBe('mcp');
  });

  it('answers a retired value with the value that replaced it, and no inherited name as one', () => {
    expect(validate({ view: 'coverage' }).view).toBe('overview');
    expect(validate({ view: 'constructor' }).view).toBeUndefined();
  });

  it('drops a value the screen cannot read from the address it writes, and keeps every key it does not own', () => {
    expect(stringifySearch(routerSearch('tab=connectors&guides=off&tag=a&tag=b'))).toBe('?guides=off&tag=a&tag=b');
    expect(stringifySearch(routerSearch('view=coverage&role=views'))).toBe('?view=overview&role=views');
  });

  it('leaves an address it can read as it arrived', () => {
    expect(stringifySearch(routerSearch('tag=a&tab=mcp&tag=b&note=a%20b'))).toBe('?tag=a&tab=mcp&tag=b&note=a%20b');
  });
});

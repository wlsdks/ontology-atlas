import { describe, expect, it } from 'vitest';

import { parseSearch, stringifySearch } from '@/shared/lib/navigation/atlas-search';
import { librarySearch } from '@/shared/lib/navigation/screen-searches';

import { nextDocsVaultSearch, type DocsVaultAddressChange } from './docs-vault-search';

/** The query the reader writes, from the query the router hands it: raw keys with the route's typed ones laid over them. */
function written(query: string, change: DocsVaultAddressChange): string {
  const raw = parseSearch(query);
  return stringifySearch(nextDocsVaultSearch({ ...raw, ...librarySearch(raw) }, change));
}

describe('nextDocsVaultSearch', () => {
  it('names the open document, and drops it for none', () => {
    expect(written('', { slug: 'foo' })).toBe('?slug=foo');
    expect(written('slug=foo', { slug: null })).toBe('');
  });

  it('keeps the document when the change names only the order', () => {
    expect(written('slug=foo', { sort: 'recent' })).toBe('?slug=foo&sort=recent');
  });

  it('omits the default order and keeps a chosen one', () => {
    expect(written('sort=recent&group=docs', { sort: 'name', group: 'folders' })).toBe('');
    expect(written('', { slug: 'README', sort: 'recent', group: 'docs' })).toBe('?slug=README&sort=recent&group=docs');
  });

  it('keeps the other order axis, and every key the reader does not own', () => {
    expect(written('group=docs&tab=ontology&guides=off', { sort: 'recent' })).toBe('?group=docs&tab=ontology&guides=off&sort=recent');
  });
});

import { expect, it } from 'vitest';

import { wikiPageTarget } from './wiki-page-in-documents';

it('opens a wiki page in the Wiki and leaves every other document where it is', () => {
  expect(wikiPageTarget({ slug: 'wiki/hours', via: 'review' }, 'open')).toEqual({ to: '/$locale/library/', search: { tab: 'wiki', page: 'wiki/hours' }, hash: 'open' });
  expect(wikiPageTarget({ slug: 'domains/wiki' }, '')).toBeNull();
  expect(wikiPageTarget({}, '')).toBeNull();
});

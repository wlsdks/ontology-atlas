import { describe, expect, it } from 'vitest';

import { textOfAddress } from '@/shared/lib/navigation/app-address';

import { runFileAddress } from './run-file-address';

describe('runFileAddress', () => {
  it.each([
    ['wiki/refunds', '/library/?tab=wiki&page=wiki%2Frefunds'],
    ['wiki/refunds.md', '/library/?tab=wiki&page=wiki%2Frefunds'],
    ['sources/terms.md', '/library/?tab=sources&source=sources%2Fterms.md'],
    ['capabilities/refund.md', '/docs/?slug=capabilities%2Frefund'],
  ])('opens %s where its kind of file is read', (path, address) => {
    expect(decodeURIComponent(textOfAddress(runFileAddress(path)))).toBe(decodeURIComponent(address));
  });
});

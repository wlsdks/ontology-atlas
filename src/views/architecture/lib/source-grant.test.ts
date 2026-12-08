import { describe, expect, it } from 'vitest';

import { folderNameOf, pickedAnotherFolder } from './source-grant';

describe('pickedAnotherFolder', () => {
  it('is false before any pick', () => {
    expect(pickedAnotherFolder(null, '/Users/probe/storefront')).toBe(false);
  });

  it('treats the bound folder with or without a trailing separator as the same folder', () => {
    expect(pickedAnotherFolder('/Users/probe/storefront/', '/Users/probe/storefront')).toBe(false);
    expect(pickedAnotherFolder('C:\\code\\storefront', 'C:\\code\\storefront\\')).toBe(false);
  });

  it('is true for a different folder, even a parent of the bound one', () => {
    expect(pickedAnotherFolder('/Users/probe', '/Users/probe/storefront')).toBe(true);
    expect(pickedAnotherFolder('/Users/probe/storefront-copy', '/Users/probe/storefront')).toBe(true);
  });
});

describe('folderNameOf', () => {
  it('names the last folder of a POSIX or Windows path', () => {
    expect(folderNameOf('/Users/probe/storefront/')).toBe('storefront');
    expect(folderNameOf('C:\\code\\storefront')).toBe('storefront');
  });
});

import { describe, expect, it } from 'vitest';

import { storesKeysInSharedKeyring } from './shared-keyring';

describe('storesKeysInSharedKeyring', () => {
  it('is true on Linux', () => {
    expect(storesKeysInSharedKeyring('Linux x86_64')).toBe(true);
    expect(storesKeysInSharedKeyring('Linux aarch64')).toBe(true);
  });

  it('is false elsewhere and when the platform is unknown', () => {
    for (const platform of ['MacIntel', 'Win32', '']) {
      expect(storesKeysInSharedKeyring(platform)).toBe(false);
    }
  });
});

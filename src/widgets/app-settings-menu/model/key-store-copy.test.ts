import { describe, expect, it } from 'vitest';

import { pasteSafetyKey } from './key-store-copy';

describe('pasteSafetyKey', () => {
  it('names the shared keyring on Linux', () => {
    expect(pasteSafetyKey('Linux x86_64')).toBe('pasteSafetyLinux');
    expect(pasteSafetyKey('Linux aarch64')).toBe('pasteSafetyLinux');
  });

  it('keeps the Keychain copy elsewhere and when the platform is unknown', () => {
    for (const platform of ['MacIntel', 'Win32', '']) {
      expect(pasteSafetyKey(platform)).toBe('pasteSafety');
    }
  });
});

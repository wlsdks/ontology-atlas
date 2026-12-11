/**
 * Linux keeps keys in the Secret Service, which any program under the person's account reads
 * without asking, so every sentence that says where a key goes says so there; macOS and Windows
 * keep a per-app store.
 */
export function storesKeysInSharedKeyring(platform: string): boolean {
  return /^linux/i.test(platform);
}

/**
 * `navigator.platform` alone, never the user agent: a test DOM reports an empty platform but a
 * user agent naming whatever machine runs the tests.
 */
export function hostPlatform(): string {
  return typeof navigator === 'undefined' ? '' : navigator.platform;
}

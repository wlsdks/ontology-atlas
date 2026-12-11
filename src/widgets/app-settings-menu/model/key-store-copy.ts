/**
 * Linux keeps keys in the Secret Service, which any program under the person's account reads
 * without asking, so the key box says so there; macOS and Windows keep the per-app Keychain copy.
 */
export function pasteSafetyKey(platform: string): 'pasteSafety' | 'pasteSafetyLinux' {
  return /^linux/i.test(platform) ? 'pasteSafetyLinux' : 'pasteSafety';
}

/**
 * `navigator.platform` alone, never the user agent: a test DOM reports an empty platform but a
 * user agent naming whatever machine runs the tests.
 */
export function hostPlatform(): string {
  return typeof navigator === 'undefined' ? '' : navigator.platform;
}

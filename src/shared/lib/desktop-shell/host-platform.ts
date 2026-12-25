export type HostPlatform = 'macos' | 'windows' | 'linux';

/**
 * Picks the host platform from what the browser or WebView reports. Pure, so
 * tests pass strings; reading `navigator` is the caller's job.
 *
 * Unrecognised input falls back to `linux`: it is the one guide a user can still
 * correct for themselves if the package manager is wrong, and all three carry the
 * download link anyway.
 */
export function hostPlatformFrom(uaOrPlatform: string): HostPlatform {
  const value = uaOrPlatform.toLowerCase();
  if (/mac|iphone|ipad|ipod|darwin/.test(value)) return 'macos';
  if (/win/.test(value)) return 'windows';
  return 'linux';
}

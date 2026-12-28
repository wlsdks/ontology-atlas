/**
 * Facts the repository knows before any build: the version (from `package.json` through
 * the `define` in `vite.config.ts` (`import.meta.env`), since importing the manifest drags it into the bundle) and minimum macOS
 * (`src-tauri/tauri.conf.json`). Per-build size and checksum come from `lib/release-state.ts`, and
 * release-facts.test.ts catches drift.
 */

/* For tools that run outside the Vite build, where `vite.config.ts` defines nothing; never a version string, since a plausible wrong one goes unchecked. */
export const RELEASE_VERSION = import.meta.env.ATLAS_PUBLIC_RELEASE_VERSION ?? 'unknown';
export const RELEASE_MIN_MACOS = "macOS 14";

/**
 * WebView2's floor, since `tauri.conf.json` has no Windows minimum. It is what runs, not what
 * was verified: `trustLineWindows` carries the unverified SmartScreen warning.
 */
export const RELEASE_MIN_WINDOWS = "Windows 10";

/** The oldest system an installer runs on; Linux is told by its C library in the sentence itself. */
export const oldestSystem = (platform: 'mac' | 'windows' | 'linux'): string => (platform === 'windows' ? RELEASE_MIN_WINDOWS : RELEASE_MIN_MACOS);

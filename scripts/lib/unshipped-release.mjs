/**
 * Cargo settings for a release program that stays on this computer or in a CI job: the tests' helper
 * programs and the MCP server an agent runs from a checkout. The shipping profile links everything
 * as one unit with fat LTO, which took 300 s after a one-line edit where these take 4 to 9 s
 * (`docs/improvements/checks/helper-programs-skip-the-shipping-link.md`).
 *
 * One set for all of them, because Cargo compiles every library again for each set of settings.
 * Nothing built with it may ship. `ATLAS_UNSHIPPED_BUILD` puts `UNSHIPPED_MARK` into the MCP program
 * (`src-tauri/crates/mcp-server/src/main.rs`); the app's build script and the MCP bundle refuse a
 * program that carries it, and the commands that package either build with `src-tauri/Cargo.toml`'s
 * own release profile first.
 */
export const UNSHIPPED_RELEASE = Object.freeze({
  CARGO_PROFILE_RELEASE_LTO: 'false',
  CARGO_PROFILE_RELEASE_CODEGEN_UNITS: '16',
  CARGO_PROFILE_RELEASE_INCREMENTAL: 'true',
  ATLAS_UNSHIPPED_BUILD: '1',
});

/** The settings as one part of a stored program's key (`scripts/lib/program-store.mjs`). */
export const unshippedReleasePart = () => ['profile', Object.entries(UNSHIPPED_RELEASE).map((pair) => pair.join('=')).join(' ')];

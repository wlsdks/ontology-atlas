/**
 * Mirrors `SETS_UP_IN_APP` in `src-tauri/src/acp/install/setup.rs`: the agents Atlas installs and
 * signs in from nothing. The screen offers the setup card only for these, so it never draws a
 * press Rust would refuse.
 */
export const SETS_UP_IN_APP: ReadonlySet<string> = new Set(['claude-acp']);

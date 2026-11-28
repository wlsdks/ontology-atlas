// Names for the server programs the harness can start, and the environment each one runs in.
import { existsSync } from 'node:fs';
import path from 'node:path';

import { GIT_ENV } from '../../../tests/differential/support/vault-fixtures.mjs';

export const FIXED_CLOCK_MS = 1_790_000_000_000;
/** A clock so far ahead that no file a run touches counts as recently written. */
export const LATE_CLOCK_MS = 4_102_444_800_000;
const UID_SEED = 'differential';
export const LOCALES = Object.freeze(['ko_KR.UTF-8', 'en_US.UTF-8']);

/**
 * @typedef {{ label: string, command: string, args: string[] }} ServerSpec
 */

function splitCommand(text) {
  const parts = [];
  for (const match of text.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)) parts.push(match[1] ?? match[2] ?? match[3]);
  return parts;
}

/** How to build the program the `rust` server names. */
export const RUST_BUILD_COMMAND = 'cargo build --release -p mcp-server --features differential-inputs --manifest-path src-tauri/Cargo.toml';

/**
 * `rust` the Rust program built with the `differential-inputs` feature, which reads the pinned
 * clock and UID seed (`ATLAS_MCP_RUST` or the cargo release path); `cmd:<command line>` any other
 * program that speaks the protocol and honours the same two variables.
 */
export function resolveServer(spec, { repoRoot }) {
  if (spec === 'rust') {
    const program = process.env.ATLAS_MCP_RUST
      ?? path.join(repoRoot, 'src-tauri', 'target', 'release', `ontology-atlas-mcp-rust${process.platform === 'win32' ? '.exe' : ''}`);
    if (!existsSync(program)) throw new Error(`no Rust program at ${program}; run ${RUST_BUILD_COMMAND} or set ATLAS_MCP_RUST`);
    return { label: 'rust', command: program, args: [] };
  }
  if (spec.startsWith('cmd:')) {
    const [command, ...args] = splitCommand(spec.slice('cmd:'.length));
    return { label: spec, command, args };
  }
  throw new Error(`unknown server "${spec}"; use rust or cmd:<command>`);
}

/** What a Windows program needs to start at all; empty elsewhere. */
function platformEnvironment(homeDir) {
  if (process.platform !== 'win32') return {};
  return {
    SystemRoot: process.env.SystemRoot,
    SYSTEMROOT: process.env.SYSTEMROOT ?? process.env.SystemRoot,
    COMSPEC: process.env.COMSPEC,
    PATHEXT: process.env.PATHEXT,
    USERPROFILE: homeDir,
    TEMP: homeDir,
    TMP: homeDir,
    HOMEDRIVE: process.env.HOMEDRIVE,
    HOMEPATH: process.env.HOMEPATH,
  };
}

/** The whole environment one server process sees; nothing is inherited but the search path. */
export function serverEnvironment({ locale, vaultPath, homeDir, extra = {}, clockMs = FIXED_CLOCK_MS }) {
  return {
    PATH: process.env.PATH ?? process.env.Path,
    HOME: homeDir,
    TMPDIR: homeDir,
    ...platformEnvironment(homeDir),
    TZ: 'UTC',
    LANG: locale,
    ...GIT_ENV,
    GIT_AUTHOR_DATE: '2026-09-21T14:13:20+00:00',
    GIT_COMMITTER_DATE: '2026-09-21T14:13:20+00:00',
    ATLAS_DIFF_CLOCK_MS: String(clockMs),
    ATLAS_DIFF_UID_SEED: UID_SEED,
    OATLAS_VAULT: vaultPath,
    ...extra,
  };
}

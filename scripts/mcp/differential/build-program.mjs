#!/usr/bin/env node
/**
 * `pnpm mcp:differential:build`: the release program with `differential-inputs`, which reads the
 * pinned clock and UID seed the goldens harness sends. The goldens compare answers, never speed or
 * size, so it links without LTO and with sixteen codegen units.
 *
 * With `ATLAS_MCP_RUST` set the harness starts the program it names, so nothing is built: a machine
 * of `checks.yml` is handed the one its plan job built (`scripts/ci/build-helper-programs.mjs`).
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const handed = process.env.ATLAS_MCP_RUST;
if (handed) {
  if (!existsSync(handed)) console.error(`[differential] ATLAS_MCP_RUST names ${handed}, which does not exist`);
  else console.log(`[differential] the harness starts ${handed} (ATLAS_MCP_RUST); nothing to build`);
  process.exit(existsSync(handed) ? 0 : 1);
}
const build = spawnSync(
  'cargo',
  ['build', '--release', '-p', 'mcp-server', '--features', 'differential-inputs', '--manifest-path', path.join('src-tauri', 'Cargo.toml')],
  {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, CARGO_PROFILE_RELEASE_LTO: 'false', CARGO_PROFILE_RELEASE_CODEGEN_UNITS: '16' },
  },
);
if (build.error) console.error(`[differential] could not start cargo: ${build.error.message}`);
process.exitCode = build.status ?? 1;

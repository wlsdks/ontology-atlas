#!/usr/bin/env node
/**
 * `pnpm mcp:differential:build`: the release program with `differential-inputs`, which reads the
 * pinned clock and UID seed the goldens harness sends. The goldens compare answers, never speed or
 * size, so it links without LTO and with sixteen codegen units, as the `mcp-program` job of
 * `checks.yml` builds its own: Cargo treats another profile as another build, and with the two apart
 * the MCP lane restored that job's dependencies and then compiled every one of them again.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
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

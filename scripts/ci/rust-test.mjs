#!/usr/bin/env node
/**
 * `pnpm rust:test [-- <nextest args>]`: the workspace's Rust tests under cargo-nextest, as CI runs
 * them, with `src-tauri/Cargo.toml` as the manifest (`-p <crate>` selects packages, `--workspace`
 * all of them, a bare word is a test-name substring filter as under `cargo test`). Profiles live in
 * `src-tauri/.config/nextest.toml`. When cargo-nextest is missing it exits 1 with one line naming
 * the install command, never falling back to `cargo test` silently.
 *
 * Doc-tests are not nextest's; the workspace has none that run (2026-12-17: 0 run, 1 ignored), and
 * CI runs `cargo test --doc` after its nextest step so one added later is covered there.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MANIFEST = path.join('src-tauri', 'Cargo.toml');

export const NEXTEST_MISSING =
  '[rust:test] cargo-nextest is not installed: run `brew install cargo-nextest` or `cargo install cargo-nextest --locked`';

/** Whether `cargo nextest --version` answered: `result` is its `spawnSync` outcome. */
export function nextestInstalled(result) {
  return !result.error && result.status === 0;
}

/** The `cargo` arguments for `argv`, a leading `--` (as `pnpm rust:test -- ...` passes it) dropped. */
export function nextestArgs(argv) {
  const extra = argv[0] === '--' ? argv.slice(1) : argv;
  return ['nextest', 'run', '--manifest-path', MANIFEST, ...extra];
}

function main(argv) {
  if (!nextestInstalled(spawnSync('cargo', ['nextest', '--version'], { cwd: ROOT, stdio: 'ignore' }))) {
    console.error(NEXTEST_MISSING);
    return 1;
  }
  const run = spawnSync('cargo', nextestArgs(argv), { cwd: ROOT, stdio: 'inherit' });
  if (run.error) {
    console.error(`[rust:test] cannot start cargo: ${run.error.message}`);
    return 1;
  }
  return run.status ?? 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}

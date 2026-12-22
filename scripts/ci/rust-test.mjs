#!/usr/bin/env node
/**
 * `pnpm rust:test [-- <nextest args>]`: the workspace's Rust tests under cargo-nextest, as CI runs
 * them, with `src-tauri/Cargo.toml` as the manifest (`-p <crate>` selects packages, `--workspace`
 * all of them, a bare word is a test-name substring filter as under `cargo test`). Profiles live in
 * `src-tauri/.config/nextest.toml`. When cargo-nextest is missing it exits 1 with one line naming
 * the install command, never falling back to `cargo test` silently.
 *
 * Doc-tests are not nextest's: `scripts/lib/check-rules/rust-doc-tests.mjs` names the libraries that
 * have them and the command that runs them, which CI and `checks:changed` use.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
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

/**
 * `env` with Git reading its settings from the empty `folder`: a global ignore file that names `.env`
 * otherwise fails tests here that pass in CI.
 */
export function withoutOwnGitSettings(env, folder) {
  return { ...env, XDG_CONFIG_HOME: folder, GIT_CONFIG_GLOBAL: path.join(folder, 'gitconfig') };
}

function main(argv) {
  if (!nextestInstalled(spawnSync('cargo', ['nextest', '--version'], { cwd: ROOT, stdio: 'ignore' }))) {
    console.error(NEXTEST_MISSING);
    return 1;
  }
  const settings = mkdtempSync(path.join(tmpdir(), 'atlas-rust-test-'));
  try {
    const run = spawnSync('cargo', nextestArgs(argv), { cwd: ROOT, stdio: 'inherit', env: withoutOwnGitSettings(process.env, settings) });
    if (run.error) {
      console.error(`[rust:test] cannot start cargo: ${run.error.message}`);
      return 1;
    }
    return run.status ?? 1;
  } finally {
    rmSync(settings, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}

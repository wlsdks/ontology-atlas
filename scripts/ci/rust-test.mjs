#!/usr/bin/env node
/**
 * `pnpm rust:test [-- <nextest args>]`: the workspace's Rust tests under cargo-nextest, as CI runs
 * them, with `src-tauri/Cargo.toml` as the manifest (`-p <crate>` selects packages, `--workspace`
 * all of them, a bare word is a test-name substring filter as under `cargo test`). Profiles live in
 * `src-tauri/.config/nextest.toml`. When cargo-nextest is missing it exits 1 with one line naming
 * the install command, never falling back to `cargo test` silently.
 *
 * The run has a temporary folder of its own, where the tests write their stand-in programs. One that
 * still runs after the run fails it, and is ended with the folder (`scripts/lib/ci/left-programs.mjs`).
 *
 * The run takes one of the computer's heavy slots, whoever starts it, unless its caller holds one.
 *
 * Doc-tests are not nextest's: `scripts/lib/check-rules/rust-doc-tests.mjs` names the libraries that
 * have them and the command that runs them, which CI and `checks:changed` use.
 */
import { spawn, spawnSync } from 'node:child_process';
import { accessSync, constants as fsConstants, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { inHeavySlot } from '../lib/heavy-slots.mjs';
import { describeLeft, endLeftPrograms, programsOfFolder } from '../lib/ci/left-programs.mjs';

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

/** Apple's stand-in for the Git of its developer tools: it finds that one and starts it, on every call. */
const LAUNCHER = '/usr/bin/git';

/**
 * `env` with the Git behind Apple's launcher first on its PATH, so that a test's Git starts once and
 * not twice. As it was wherever another Git comes first, or the launcher does not say what it starts.
 */
export function withGitItself(env, { launcher = LAUNCHER, platform = process.platform } = {}) {
  if (platform !== 'darwin') return env;
  const first = (env.PATH ?? '').split(path.delimiter).map((folder) => path.join(folder, 'git')).find(starts);
  if (first !== launcher) return env;
  const folder = spawnSync(launcher, ['--exec-path'], { env, encoding: 'utf8' }).stdout?.trim();
  return folder && starts(path.join(folder, 'git')) ? { ...env, PATH: `${folder}${path.delimiter}${env.PATH}` } : env;
}

function starts(file) {
  try {
    accessSync(file, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * The compile cache keeps running after the build that starts it, and works in the temporary folder it
 * was started with. Started here, that is not the run's own, which goes with the run.
 */
function startCompileCache(env) {
  spawnSync('sccache', ['--start-server'], { env, stdio: 'ignore' });
}

/** Runs `command` to its end and resolves its exit code. */
function runToItsEnd(command, args, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, options);
    // In a heavy step the whole process group is stopped, and nextest kills its tests at a second signal.
    const forward = () => { if (process.env.ATLAS_HEAVY_LOCK_HELD !== '1') child.kill('SIGTERM'); };
    process.on('SIGTERM', forward);
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      process.off('SIGTERM', forward);
      resolve(code ?? 128 + constants.signals[signal]);
    });
  });
}

/** As `runToItsEnd`, in a temporary folder of its own; 1 when a passed run left a program there. */
export async function runLeavingNothing(command, args, { error = process.stderr, timeToEndMs, env = process.env, ...options }) {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'atlas-rust-')));
  try {
    const code = await runToItsEnd(command, args, { ...options, env: { ...env, TMPDIR: folder } });
    const left = await endLeftPrograms(() => programsOfFolder(folder), { timeToEndMs });
    if (left.length > 0) error.write(describeLeft(left));
    return code || (left.length > 0 ? 1 : 0);
  } finally {
    try {
      rmSync(folder, { recursive: true, force: true });
    } catch (problem) {
      error.write(`[rust:test] ${folder} stays: ${problem.message}\n`);
    }
  }
}

async function main(argv) {
  if (!nextestInstalled(spawnSync('cargo', ['nextest', '--version'], { cwd: ROOT, stdio: 'ignore' }))) {
    console.error(NEXTEST_MISSING);
    return 1;
  }
  const run = process.platform === 'win32' ? runToItsEnd : runLeavingNothing;
  try {
    return await inHeavySlot({ name: 'rust:test', cwd: ROOT }, (env) => {
      // A stop ends nextest, and this process stays to look and clean up. A terminal sends its own to
      // nextest too, and one more from here would make nextest kill its tests at once. A run that still
      // waits for its slot has nothing to clean up, so a stop ends it.
      for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => {});
      startCompileCache(env);
      return run('cargo', nextestArgs(argv), { cwd: ROOT, stdio: 'inherit', env: withGitItself(env) });
    });
  } catch (error) {
    console.error(`[rust:test] cannot start cargo: ${error.message}`);
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}

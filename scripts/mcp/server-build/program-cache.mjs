/**
 * Built MCP programs shared by every worktree of one clone, so a worktree whose program sources match
 * one already built takes that program instead of compiling it again (a release build is 35-45 s and
 * 78 s of CPU, and agents open worktrees by the dozen).
 *
 * A program is stored under a key that is the SHA-256 of everything the build reads that can change
 * its bytes: the launcher's build inputs (`serverBuildInputs`, by path and content), the toolchain
 * file, `rustc -vV` as run in the checkout, the target triple, and the Rust flags in the environment.
 * The launcher still judges freshness by modification time; a restored program is written now, so it
 * is current against sources whose content it was built from.
 *
 * The store is `<git common dir>/atlas-mcp-programs/`, beside the clone's objects, and keeps the
 * newest `KEEP` programs. Only a verified release build for the host is stored.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
} from 'node:fs';
import path from 'node:path';

import { programPath, serverBuildInputs } from '../../../mcp/src/index.js';
import { replacePlacedProgram } from '../../packaging/replace-placed-program.mjs';

export const KEEP = 8;
const RUST_FLAG_ENV = /^(?:RUSTFLAGS|CARGO_ENCODED_RUSTFLAGS|CARGO_PROFILE_RELEASE_\w+|CARGO_BUILD_\w+)$/;

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return result.status === 0 ? result.stdout : null;
}

/** The folder shared by this clone's worktrees, or null outside Git. */
export function storeFolder(checkout, git = run) {
  const common = git('git', ['rev-parse', '--git-common-dir'], checkout);
  return common ? path.join(path.resolve(checkout, common.trim()), 'atlas-mcp-programs') : null;
}

/** The program's key, or null when the compiler cannot be asked (then nothing is shared). */
export function programKey(checkout, { env = process.env, rustc = run } = {}) {
  const program = programPath(checkout);
  const compiler = rustc('rustc', ['-vV'], checkout);
  const inputs = serverBuildInputs(checkout);
  if (program === null || compiler === null || inputs.length === 0) return null;
  const hash = createHash('sha256');
  const part = (label, value) => hash.update(`${label}\0${value.length}\0`).update(value);
  part('program', path.basename(program));
  part('rustc', compiler);
  const toolchain = path.join(checkout, 'rust-toolchain.toml');
  if (existsSync(toolchain)) part('toolchain', readFileSync(toolchain));
  for (const name of Object.keys(env).filter((key) => RUST_FLAG_ENV.test(key)).sort()) part(`env ${name}`, env[name]);
  for (const file of inputs) part(path.relative(checkout, file).split(path.sep).join('/'), readFileSync(file));
  return hash.digest('hex');
}

/** Copies `from` to `to` through a sibling and a rename, so a reader never sees a partial file. */
function copyWhole(from, to) {
  const staging = `${to}.${process.pid}.new`;
  copyFileSync(from, staging, constants.COPYFILE_FICLONE);
  chmodSync(staging, 0o755);
  return staging;
}

/**
 * Places the stored program for this checkout's sources. Returns 'restored', or 'miss' when none is
 * stored (or the store cannot be read), so the caller builds.
 */
export function restoreProgram(checkout, { key = programKey(checkout), store = storeFolder(checkout) } = {}) {
  if (!key || !store) return 'miss';
  const stored = path.join(store, key);
  const placed = programPath(checkout);
  if (!existsSync(stored) || placed === null) return 'miss';
  try {
    mkdirSync(path.dirname(placed), { recursive: true });
    replacePlacedProgram(placed, copyWhole(stored, placed));
    const now = new Date();
    utimesSync(placed, now, now);
    utimesSync(stored, now, now);
    return 'restored';
  } catch {
    return 'miss';
  }
}

/** Stores the placed program under `key` and keeps the newest `KEEP`. Never throws. */
export function storeProgram(checkout, key, { store = storeFolder(checkout) } = {}) {
  const placed = programPath(checkout);
  if (!key || !store || placed === null || !existsSync(placed)) return false;
  try {
    mkdirSync(store, { recursive: true });
    renameSync(copyWhole(placed, path.join(store, key)), path.join(store, key));
    const entries = readdirSync(store)
      .filter((name) => /^[0-9a-f]{64}$/.test(name))
      .map((name) => ({ name, at: statSync(path.join(store, name)).mtimeMs }))
      .sort((a, b) => b.at - a.at);
    for (const { name } of entries.slice(KEEP)) rmSync(path.join(store, name), { force: true });
    return true;
  } catch {
    return false;
  }
}

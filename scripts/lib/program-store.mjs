/**
 * Built Rust programs shared by every worktree of one clone, so a worktree whose program sources
 * match one already built takes that program instead of compiling it again. The MCP program
 * (`scripts/mcp/server-build/program-cache.mjs`) and `site-data` (`scripts/packaging/build-site-data.mjs`)
 * each keep a store here. It imports nothing of either program, so the many files that only ask
 * whether `site-data` is current do not reach the MCP server's code through it.
 *
 * A program is stored under a key that is the SHA-256 of everything the build reads that can change
 * its bytes (`buildKey`): the build's inputs (by path and content), the toolchain file, `rustc -vV`
 * as run in the checkout (its host line names the target), the program's name, the Rust flags in the
 * environment, and any part the caller adds, such as the Cargo command. `CARGO_BUILD_JOBS` is left
 * out: it sets how many crates compile at once, not what they compile to, and the shared runner slots
 * set it (`scripts/lib/heavy-slots.mjs`) where a plain build does not. Callers judge freshness by
 * modification time; a restored program is written now, so it is current against sources whose
 * content it was built from.
 *
 * Beside each program, `<key>.sha256` holds the SHA-256 of its bytes, written when it is stored. A
 * restore checks the copy it is about to place against it; a missing or different checksum is a
 * miss, so the caller builds and stores a good program over the bad one.
 *
 * A store is `<git common dir>/<name>/`, beside the clone's objects, and keeps the newest `KEEP`
 * programs. Only a successful build for the host is stored.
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
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

import { replacePlacedProgram } from '../packaging/replace-placed-program.mjs';

export const KEEP = 8;
const RUST_FLAG_ENV = /^(?:RUSTFLAGS|CARGO_ENCODED_RUSTFLAGS|CARGO_PROFILE_\w+|CARGO_BUILD_\w+)$/;
const NOT_IN_BYTES = new Set(['CARGO_BUILD_JOBS']);
const CHECKSUM = '.sha256';

/** The Rust flags `env` sets that can change what a build compiles to, as `[name, value]` by name. */
export function rustFlags(env) {
  return Object.keys(env).filter((key) => RUST_FLAG_ENV.test(key) && !NOT_IN_BYTES.has(key)).sort().map((name) => [name, env[name]]);
}

export function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return result.status === 0 ? result.stdout : null;
}

const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

/** The store `name` shared by this clone's worktrees, or null outside Git. */
export function storeFolder(checkout, name, git = run) {
  const common = git('git', ['rev-parse', '--git-common-dir'], checkout);
  return common ? path.join(path.resolve(checkout, common.trim()), name) : null;
}

/**
 * The key of `program` built from `inputs` with `parts` (label and text pairs) added, or null when
 * the compiler cannot be asked or there is nothing to build from (then nothing is shared).
 */
export function buildKey(checkout, { program, inputs, parts = [], env = process.env, rustc = run }) {
  const compiler = rustc('rustc', ['-vV'], checkout);
  if (program === null || compiler === null || inputs.length === 0) return null;
  const hash = createHash('sha256');
  const part = (label, value) => hash.update(`${label}\0${value.length}\0`).update(value);
  part('program', path.basename(program));
  part('rustc', compiler);
  const toolchain = path.join(checkout, 'rust-toolchain.toml');
  if (existsSync(toolchain)) part('toolchain', readFileSync(toolchain));
  for (const [name, value] of rustFlags(env)) part(`env ${name}`, value);
  for (const [label, value] of parts) part(`part ${label}`, value);
  for (const file of inputs) part(path.relative(checkout, file).split(path.sep).join('/'), readFileSync(file));
  return hash.digest('hex');
}

/** Copies `from` beside `to`, cloning where the disk can, and returns the copy's name. */
function copyBeside(from, to) {
  const staging = `${to}.${process.pid}.new`;
  copyFileSync(from, staging, constants.COPYFILE_FICLONE);
  chmodSync(staging, 0o755);
  return staging;
}

/**
 * Places the program stored under `key` at `placed`. Returns 'restored', or 'miss' when none is
 * stored, its checksum is missing or does not match, or the store cannot be read, so the caller
 * builds.
 */
export function restoreStored({ key, store, placed }) {
  if (!key || !store || !placed) return 'miss';
  const stored = path.join(store, key);
  if (!existsSync(stored) || !existsSync(`${stored}${CHECKSUM}`)) return 'miss';
  let staging = null;
  try {
    const expected = readFileSync(`${stored}${CHECKSUM}`, 'utf8').trim();
    mkdirSync(path.dirname(placed), { recursive: true });
    staging = copyBeside(stored, placed);
    if (sha256(staging) !== expected) return 'miss';
    replacePlacedProgram(placed, staging);
    staging = null;
    const now = new Date();
    utimesSync(placed, now, now);
    utimesSync(stored, now, now);
    return 'restored';
  } catch {
    return 'miss';
  } finally {
    if (staging) rmSync(staging, { force: true });
  }
}

/** Stores the program at `placed` under `key` and keeps the newest `KEEP`. Never throws. */
export function storeBuilt({ key, store, placed }) {
  if (!key || !store || !placed || !existsSync(placed)) return false;
  try {
    mkdirSync(store, { recursive: true });
    const stored = path.join(store, key);
    const staging = copyBeside(placed, stored);
    const sum = `${stored}${CHECKSUM}.${process.pid}.new`;
    writeFileSync(sum, `${sha256(staging)}\n`);
    renameSync(sum, `${stored}${CHECKSUM}`);
    renameSync(staging, stored);
    const entries = readdirSync(store)
      .filter((name) => /^[0-9a-f]{64}$/.test(name))
      .map((name) => ({ name, at: statSync(path.join(store, name)).mtimeMs }))
      .sort((a, b) => b.at - a.at);
    for (const { name } of entries.slice(KEEP)) {
      rmSync(path.join(store, name), { force: true });
      rmSync(path.join(store, `${name}${CHECKSUM}`), { force: true });
    }
    return true;
  } catch {
    return false;
  }
}

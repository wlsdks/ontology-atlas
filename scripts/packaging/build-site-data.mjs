#!/usr/bin/env node
/**
 * Builds the `site-data` program (`src-tauri/crates/site-data`), which answers Flat layout requests,
 * measures title widths, reads a source's text and searches an open folder's names for the site build
 * and the tests. The installed app never runs it.
 *
 *   node scripts/packaging/build-site-data.mjs
 *   node scripts/packaging/build-site-data.mjs --inputs-digest
 *                              prints one digest of everything the program is built from and builds
 *                              nothing; the browser suite keys its cache of the program on it
 *
 * The program is Cargo's own release output, `src-tauri/target/release/site-data`. Its callers
 * refuse it when it is older than a file it is built from (`siteDataRefusal`), so after a
 * successful build its time is set to now: Cargo leaves a program it did not need to relink with
 * its old time, and an edit to a file Cargo does not read (a manifest comment) would otherwise be
 * refused forever.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, utimesSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SITE_DATA_BUILD_COMMAND = 'node scripts/packaging/build-site-data.mjs';

const PROGRAM_CRATE = 'site-data';

/** Where the built program is in the checkout at `root`. */
export function siteDataProgramPath(root, platform = process.platform) {
  return path.join(root, 'src-tauri', 'target', 'release', `site-data${platform === 'win32' ? '.exe' : ''}`);
}

/** The crate folders `crate` is built from: itself and every crate its manifests name by `path`. */
function crateFolders(workspace, crate, found = new Set()) {
  const folder = path.join(workspace, 'crates', crate);
  if (found.has(folder) || !existsSync(path.join(folder, 'Cargo.toml'))) return found;
  found.add(folder);
  const manifest = readFileSync(path.join(folder, 'Cargo.toml'), 'utf8');
  for (const [, dependency] of manifest.matchAll(/\bpath\s*=\s*"\.\.\/([^"/]+)"/g)) {
    crateFolders(workspace, dependency, found);
  }
  return found;
}

/** Every file of a crate folder that can change the program; its tests, examples and notes cannot. */
function* filesBuiltFrom(folder, top = true) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.isDirectory() && top && ['tests', 'examples', 'target'].includes(entry.name)) continue;
    if (entry.isFile() && top && entry.name.endsWith('.md')) continue;
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) yield* filesBuiltFrom(full, false);
    else if (entry.isFile()) yield full;
  }
}

/** Every file the program is built from: the workspace manifest and lock, and its crates' sources. */
export function siteDataBuildInputs(root) {
  const workspace = path.join(root, 'src-tauri');
  const files = [path.join(workspace, 'Cargo.toml'), path.join(workspace, 'Cargo.lock')];
  for (const folder of crateFolders(workspace, PROGRAM_CRATE)) files.push(...filesBuiltFrom(folder));
  return files.filter((file) => existsSync(file));
}

/** One SHA-256 over the build inputs, the pinned toolchain and this script, each by path and content. */
export function siteDataInputsDigest(root) {
  const digest = createHash('sha256');
  const files = [...siteDataBuildInputs(root), path.join(root, 'rust-toolchain.toml'), fileURLToPath(import.meta.url)];
  const named = files.map((file) => [path.relative(root, file).split(path.sep).join('/'), file]);
  for (const [name, file] of named.sort(([left], [right]) => (left < right ? -1 : 1))) {
    digest.update(`${name}\0${createHash('sha256').update(readFileSync(file)).digest('hex')}\n`);
  }
  return digest.digest('hex');
}

/**
 * Why the program at `root` must not answer, naming the build command, or null when it is at least
 * as new as every file it is built from. One stat per input.
 */
export function siteDataRefusal(root, platform = process.platform) {
  const program = siteDataProgramPath(root, platform);
  const relative = path.relative(root, program);
  if (!existsSync(program)) {
    return `${relative} is not built; run \`${SITE_DATA_BUILD_COMMAND}\``;
  }
  const builtMs = statSync(program).mtimeMs;
  const newer = siteDataBuildInputs(root).find((file) => statSync(file).mtimeMs > builtMs);
  if (newer === undefined) return null;
  return `${relative} is older than ${path.relative(root, newer)}; run \`${SITE_DATA_BUILD_COMMAND}\``;
}

function build(root) {
  const manifest = path.join(root, 'src-tauri', 'Cargo.toml');
  if (!existsSync(manifest)) throw new Error('src-tauri/Cargo.toml not found (run from the repository root)');
  const cargoArgs = ['build', '--release', '--locked', '-p', PROGRAM_CRATE, '--manifest-path', manifest];
  console.log(`▸ cargo ${cargoArgs.join(' ')}`);
  // The program's callers look for it in the checkout's own target folder.
  const env = { ...process.env };
  delete env.CARGO_TARGET_DIR;
  const built = spawnSync('cargo', cargoArgs, { stdio: 'inherit', cwd: root, env });
  if (built.error) throw new Error(`cargo could not start: ${built.error.message}; install Rust with rustup`);
  if (built.status !== 0) throw new Error(`cargo build failed with exit ${built.status}`);
  const program = siteDataProgramPath(root);
  if (!existsSync(program)) throw new Error(`cargo reported success but ${program} is missing`);
  const now = new Date();
  utimesSync(program, now, now);
  console.log(`✔ ${path.relative(root, program)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.includes('--inputs-digest')) console.log(siteDataInputsDigest(process.cwd()));
    else build(process.cwd());
  } catch (error) {
    console.error(`✖ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

/**
 * Builds the `site-data` program (`src-tauri/crates/site-data`), which answers Flat layout requests,
 * reads a source's text and searches an open folder's names for the site build and the tests. The installed app never runs it.
 *
 *   node scripts/packaging/build-site-data.mjs
 *   node scripts/packaging/build-site-data.mjs --inputs-digest
 *                              prints one digest of everything the program is built from and builds
 *                              nothing; the browser suite keys its cache of the program on it
 *   node scripts/packaging/build-site-data.mjs --restore
 *                              places this clone's stored build of the same sources, if there is one,
 *                              and builds nothing; the `post-checkout` hook runs it for a new worktree
 *
 * The program is Cargo's own release output, `src-tauri/target/release/site-data`. Its callers
 * refuse it when it is older than a file it is built from (`siteDataRefusal`), so after a
 * successful build its time is set to now: Cargo leaves a program it did not need to relink with
 * its old time, and an edit to a file Cargo does not read (a manifest comment) would otherwise be
 * refused forever.
 *
 * Before building, it places the program another worktree of this clone built from the same sources
 * and compiler, from the store `<git common dir>/atlas-site-data-programs/`
 * (`scripts/packaging/site-data-store.mjs`, which checks the copy's SHA-256), and after a build it
 * stores the program for the next worktree. CI never uses the store, and `OATLAS_SITE_DATA_STORE=0`
 * turns it off.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, utimesSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { UNSHIPPED_RELEASE } from '../lib/unshipped-release.mjs';

export const SITE_DATA_BUILD_COMMAND = 'node scripts/packaging/build-site-data.mjs';

const PROGRAM_CRATE = 'site-data';
/** The Cargo command that builds the program, without the manifest path; part of its store key. */
export const SITE_DATA_CARGO_BUILD = Object.freeze(['build', '--release', '--locked', '-p', PROGRAM_CRATE]);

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

/** One SHA-256 over the build inputs, the pinned toolchain, the release settings and this script, each by path and content. */
export function siteDataInputsDigest(root) {
  const digest = createHash('sha256');
  const settings = fileURLToPath(new URL('../lib/unshipped-release.mjs', import.meta.url));
  const files = [...siteDataBuildInputs(root), path.join(root, 'rust-toolchain.toml'), settings, fileURLToPath(import.meta.url)];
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

/**
 * The store is loaded at run time from a computed path, not imported: a browser spec's kept pass is
 * keyed on its imports (`scripts/lib/ci/kept-passes/browser-passes.mjs`), which may not read
 * variables or start programs, and the specs that import this module only for the program's path
 * depend on the program's bytes, which its build inputs already key, not on how it reached the
 * checkout. The file has no `#!` line because Vitest's browser-like transform puts a helper import
 * for this load above line 1, where a `#!` line must stay.
 */
const loadStore = () => import(pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), 'site-data-store.mjs')).href);

function build(root, { restoreSiteData, siteDataKey, siteDataStore, storeSiteData }) {
  const manifest = path.join(root, 'src-tauri', 'Cargo.toml');
  if (!existsSync(manifest)) throw new Error('src-tauri/Cargo.toml not found (run from the repository root)');
  const store = siteDataStore(root);
  const key = store ? siteDataKey(root) : null;
  if (key && restoreSiteData(root, { store, key }) === 'restored') {
    console.log(`✔ ${path.relative(root, siteDataProgramPath(root))} — placed from this clone's build of the same sources`);
    return;
  }
  const cargoArgs = [...SITE_DATA_CARGO_BUILD, '--manifest-path', manifest];
  console.log(`▸ cargo ${cargoArgs.join(' ')}`);
  // The program's callers look for it in the checkout's own target folder.
  const env = { ...process.env, ...UNSHIPPED_RELEASE };
  delete env.CARGO_TARGET_DIR;
  const built = spawnSync('cargo', cargoArgs, { stdio: 'inherit', cwd: root, env });
  if (built.error) throw new Error(`cargo could not start: ${built.error.message}; install Rust with rustup`);
  if (built.status !== 0) throw new Error(`cargo build failed with exit ${built.status}`);
  const program = siteDataProgramPath(root);
  if (!existsSync(program)) throw new Error(`cargo reported success but ${program} is missing`);
  const now = new Date();
  utimesSync(program, now, now);
  console.log(`✔ ${path.relative(root, program)}`);
  // A source edited during the build may or may not be in the program, so it is stored only when
  // the sources still match the key.
  if (key && siteDataKey(root) === key) storeSiteData(root, key, store);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const fail = (error) => {
    console.error(`✖ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  };
  // Not awaited at the top level: the store imports this module, which must finish loading first.
  const run = (store) => {
    if (process.argv.includes('--inputs-digest')) console.log(siteDataInputsDigest(process.cwd()));
    else if (!process.argv.includes('--restore')) build(process.cwd(), store);
    else if (store.restoreSiteData(process.cwd()) === 'restored') console.error("[site-data] Placed this clone's build of the same sources.");
  };
  if (process.argv.includes('--inputs-digest')) {
    try {
      run(null);
    } catch (error) {
      fail(error);
    }
  } else loadStore().then(run).catch(fail);
}

/**
 * Builds the `site-data` program (`src-tauri/crates/site-data`), which answers Flat layout requests,
 * reads a source's text and searches an open folder's names for the site build and the tests. The installed app never runs it.
 *
 *   node scripts/packaging/build-site-data.mjs
 *   node scripts/packaging/build-site-data.mjs --restore
 *                              places this clone's stored build of the same sources, if there is one,
 *                              and builds nothing; the `post-checkout` hook runs it for a new worktree
 *
 * The program is Cargo's own output, `src-tauri/target/debug/site-data`. Its callers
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
import { existsSync, readdirSync, readFileSync, statSync, utimesSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { programDigest } from '../lib/packaging/program-inputs.mjs';

export const SITE_DATA_BUILD_COMMAND = 'node scripts/packaging/build-site-data.mjs';

const PROGRAM_CRATE = 'site-data';
/**
 * Which Cargo profile builds the program where; nothing else says it.
 *
 * - `usual`: this script, on a computer and in `e2e.yml`. `dev` shares its compiled libraries with the
 *   tests, and a new worktree is given them (`scripts/worktrees/seed-rust-crates.mjs`).
 * - `besideMcp`: the plan job of `checks.yml` (`scripts/ci/build-helper-programs.mjs`). One Cargo call
 *   there compiles the crates this program shares with the MCP program, which is built with `local`;
 *   with `dev` they would be compiled twice. The program is placed where the usual one is.
 *
 * The profile is part of the digest CI caches the program under, so neither is taken for the other.
 */
export const SITE_DATA_PROFILES = Object.freeze({ usual: 'dev', besideMcp: 'local' });
/** The Cargo command that builds the program, without the manifest path; part of its store key. */
export const SITE_DATA_CARGO_BUILD = Object.freeze(['build', '--profile', SITE_DATA_PROFILES.usual, '--locked', '-p', PROGRAM_CRATE]);

/** Where the built program is in the checkout at `root`. */
export function siteDataProgramPath(root, platform = process.platform) {
  return path.join(root, 'src-tauri', 'target', 'debug', `site-data${platform === 'win32' ? '.exe' : ''}`);
}

const TEST_DEPENDENCIES = /^\s*\[\s*(?:target\s*\.\s*(?:'[^']*'|"[^"]*"|[\w-]+)\s*\.\s*)?dev-dependencies\s*[.\]]/;

/** A manifest without what only its crate's own tests are built from. */
function builtPart(manifest) {
  let tests = false;
  return manifest.split('\n').filter((line) => {
    if (/^\s*\[/.test(line)) tests = TEST_DEPENDENCIES.test(line);
    return !tests;
  }).join('\n');
}

/** The crate folders `crate` is built from: itself and every crate its manifests name by `path`, but for their tests. */
function crateFolders(workspace, crate, found = new Set()) {
  const folder = path.join(workspace, 'crates', crate);
  if (found.has(folder) || !existsSync(path.join(folder, 'Cargo.toml'))) return found;
  found.add(folder);
  const manifest = builtPart(readFileSync(path.join(folder, 'Cargo.toml'), 'utf8'));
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

/** The digest of everything the program is built from (`programDigest`), this script, `scripts` and the profile among it. */
export function siteDataInputsDigest(root, scripts = [], profile = SITE_DATA_PROFILES.usual) {
  return programDigest(root, { crate: PROGRAM_CRATE, files: siteDataBuildInputs(root), profile, scripts: [fileURLToPath(import.meta.url), ...scripts] });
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
const beside = (file) => pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), file)).href;
const loadStore = () => import(beside('site-data-store.mjs'));
/** Loaded the same way for the same reason. */
const loadTurns = () => import(beside('../lib/heavy-slots.mjs'));

function build(root, { restoreSiteData, siteDataKey, siteDataStore, storeSiteData }, { heavyArgs, leasePlan, quote }) {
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
  const env = { ...process.env };
  delete env.CARGO_TARGET_DIR;
  // Its turn among the heavy steps: a landing builds this in a folder of its own, beside whatever runs.
  const [starter, args] = leasePlan(env).lease
    ? [process.execPath, heavyArgs(['cargo', ...cargoArgs].map(quote).join(' '), 'site-data build')]
    : ['cargo', cargoArgs];
  const built = spawnSync(starter, args, { stdio: 'inherit', cwd: root, env });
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

if (import.meta.main) {
  const fail = (error) => {
    console.error(`✖ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  };
  // Not awaited at the top level: the store imports this module, which must finish loading first.
  Promise.all([loadStore(), loadTurns()]).then(([store, turns]) => {
    if (!process.argv.includes('--restore')) build(process.cwd(), store, turns);
    else if (store.restoreSiteData(process.cwd()) === 'restored') console.error("[site-data] Placed this clone's build of the same sources.");
  }).catch(fail);
}

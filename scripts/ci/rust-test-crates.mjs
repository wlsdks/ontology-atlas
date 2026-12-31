#!/usr/bin/env node
/**
 * Which Rust workspace crates run their tests on Linux alone and which on macOS and Windows, as
 * `-p <crate>` arguments for `cargo nextest run` and `cargo test`.
 *
 *   node scripts/ci/rust-test-crates.mjs --set=portable    # Linux: crates whose code is the same on every OS
 *   node scripts/ci/rust-test-crates.mjs --set=platform    # macOS and Windows: the app and every other crate
 *   node scripts/ci/rust-test-crates.mjs --set=installed   # Windows only: crates whose tests read node_modules
 *   node scripts/ci/rust-test-crates.mjs --set=app         # Linux: the app and the crates cut from it, whose Linux branches no other job compiles
 *   node scripts/ci/rust-test-crates.mjs --set=all         # every crate, for clippy over a selection
 *
 * When `RUST_CRATES` is set (a space-separated list from `scripts/ci/rust-impact.mjs`), each set keeps
 * only the crates it names; an empty list prints nothing, so the caller must skip the cargo call.
 *
 * A crate is portable when no source or test file branches on the operating system (`cfg(windows)`,
 * `cfg(unix)`, `cfg(target_os)`, `cfg(target_family)`, `std::os::unix`, `std::os::windows`) and its
 * own sources touch neither the file system nor processes (`std::fs`, `std::process`). Such a crate
 * computes the same answer on every OS, so one run on Linux proves it; a file system or process
 * crate behaves differently on APFS, NTFS and ext4, so it runs where the app ships. Tests that only
 * plant fixtures in a temporary folder do not make a crate platform-bound. A crate that links Tauri,
 * itself or through a crate beside it, is not portable either: on Linux it needs the system's window
 * libraries, which the Linux job of the portable crates does not install. The root package is the
 * Tauri app and always runs on macOS and Windows, and so does a crate cut from it (`kind = "area"`).
 *
 * A crate whose files climb out of the crate into the checkout's `../node_modules/` needs
 * `pnpm install` before its tests; a `node_modules` folder
 * a test plants in a vault is not such a read. Of the three jobs only the Windows one installs, so such a
 * crate is in the `installed` set, which that job runs after the platform set; the macOS job stays
 * as long as it is and the Linux job needs no install.
 *
 * The rule reads the files, so a crate that gains a gate moves to the platform set by itself.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { areaCrates, isAreaManifest } from '../lib/area-crates.mjs';

const OS_GATE = /\bcfg(?:!|_attr)?\s*\([^\n]*?\b(?:windows|unix|target_os|target_family)\b|\bstd::os::(?:unix|windows)\b/;
const SYSTEM_ACCESS = /\bstd::(?:fs|process)\b|\buse\s+std::\{[^}]*\b(?:fs|process)\b/;
const NEEDS_INSTALL = /\.\.\/node_modules\//;
const TAURI = /^\s*tauri\s*=/m;
const CRATE_BESIDE = /\bpath\s*=\s*"(\.\.\/[^"]+)"/g;
const APP_PACKAGE = 'ontology-atlas';
const SETS = ['portable', 'platform', 'installed', 'app', 'all'];

function rustFiles(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory).flatMap((name) => {
    const file = path.join(directory, name);
    if (statSync(file).isDirectory()) return rustFiles(file);
    return name.endsWith('.rs') ? [file] : [];
  });
}

function anyFileMatches(files, pattern) {
  return files.some((file) => pattern.test(readFileSync(file, 'utf8')));
}

/** The package name a crate's `Cargo.toml` declares under `[package]`. */
export function packageName(manifest) {
  const section = /^\[package\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(manifest)?.[1] ?? '';
  const name = /^\s*name\s*=\s*"([^"]+)"/m.exec(section)?.[1];
  if (!name) throw new Error('a workspace crate names no package');
  return name;
}

/** The `members` list of the workspace manifest. */
export function workspaceMembers(manifest) {
  const list = /^\s*members\s*=\s*\[([\s\S]*?)\]/m.exec(manifest)?.[1];
  if (list === undefined) throw new Error('src-tauri/Cargo.toml lists no workspace members');
  return [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
}

/** Whether the crate at `directory` builds Tauri, itself or through a crate beside it. */
function linksTauri(directory, seen = new Set()) {
  const file = path.join(directory, 'Cargo.toml');
  if (seen.has(file) || !existsSync(file)) return false;
  seen.add(file);
  const manifest = readFileSync(file, 'utf8');
  if (TAURI.test(manifest)) return true;
  return [...manifest.matchAll(CRATE_BESIDE)].some((beside) => linksTauri(path.join(directory, beside[1]), seen));
}

/** Whether the crate at `directory` runs the same on every OS, by the rule in this file's header. */
export function isPortableCrate(directory) {
  const manifest = path.join(directory, 'Cargo.toml');
  if (existsSync(manifest) && isAreaManifest(readFileSync(manifest, 'utf8'))) return false;
  if (linksTauri(directory)) return false;
  const sources = rustFiles(path.join(directory, 'src'));
  const tests = ['tests', 'benches', 'examples'].flatMap((folder) => rustFiles(path.join(directory, folder)));
  if (anyFileMatches([...sources, ...tests], OS_GATE)) return false;
  return !anyFileMatches(sources, SYSTEM_ACCESS);
}

/** Whether the crate at `directory` reads the checkout's JavaScript dependencies, so its tests need `pnpm install`. */
export function needsInstalledDependencies(directory) {
  const files = ['src', 'tests', 'benches', 'examples'].flatMap((folder) => rustFiles(path.join(directory, folder)));
  return anyFileMatches(files, NEEDS_INSTALL);
}

/**
 * `{ portable, platform, installed }`: package names, each workspace crate in exactly one, the app in
 * `platform`.
 */
export function rustTestCrates(workspace) {
  const manifest = readFileSync(path.join(workspace, 'Cargo.toml'), 'utf8');
  const portable = [];
  const installed = [];
  const platform = [packageName(manifest)];
  if (platform[0] !== APP_PACKAGE) throw new Error(`the root package is ${platform[0]}, not ${APP_PACKAGE}`);
  for (const member of workspaceMembers(manifest)) {
    const directory = path.join(workspace, member);
    const name = packageName(readFileSync(path.join(directory, 'Cargo.toml'), 'utf8'));
    if (needsInstalledDependencies(directory)) installed.push(name);
    else (isPortableCrate(directory) ? portable : platform).push(name);
  }
  return {
    portable: portable.sort(),
    platform: [platform[0], ...platform.slice(1).sort()],
    installed: installed.sort(),
  };
}

/** The app and the crates cut from it. */
export const appCrates = (root) => [APP_PACKAGE, ...areaCrates(root)];

/**
 * The crates of `set` in `sets`, or of every set for `all`, keeping only the names in `selected` when
 * a selection is given.
 */
export function cratesOfSet(sets, set, selected) {
  const crates = set === 'all' ? [...sets.platform, ...sets.portable, ...sets.installed] : sets[set];
  if (!crates) throw new Error(`unknown set ${set}`);
  if (selected === undefined) return crates;
  const keep = new Set(selected.split(/\s+/).filter(Boolean));
  return crates.filter((name) => keep.has(name));
}

if (import.meta.main) {
  const set = process.argv.slice(2).find((argument) => argument.startsWith('--set='))?.slice('--set='.length);
  if (!SETS.includes(set)) {
    console.error(`usage: rust-test-crates.mjs --set=${SETS.join('|')}`);
    process.exit(2);
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const sets = { ...rustTestCrates(path.join(root, 'src-tauri')), app: appCrates(root) };
  const crates = cratesOfSet(sets, set, process.env.RUST_CRATES);
  console.log(crates.map((name) => `-p ${name}`).join(' '));
}

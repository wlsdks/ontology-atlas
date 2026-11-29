#!/usr/bin/env node
/**
 * Which Rust workspace crates run their tests on Linux alone and which on macOS and Windows, as
 * `-p <crate>` arguments for `cargo test`.
 *
 *   node scripts/ci/rust-test-crates.mjs --set=portable   # Linux: crates whose code is the same on every OS
 *   node scripts/ci/rust-test-crates.mjs --set=platform   # macOS and Windows: the app and every other crate
 *
 * A crate is portable when no source or test file branches on the operating system (`cfg(windows)`,
 * `cfg(unix)`, `cfg(target_os)`, `cfg(target_family)`, `std::os::unix`, `std::os::windows`) and its
 * own sources touch neither the file system nor processes (`std::fs`, `std::process`). Such a crate
 * computes the same answer on every OS, so one run on Linux proves it; a file system or process
 * crate behaves differently on APFS, NTFS and ext4, so it runs where the app ships. Tests that only
 * plant fixtures in a temporary folder do not make a crate platform-bound. The root package is the
 * Tauri app and always runs on macOS and Windows.
 *
 * The rule reads the files, so a crate that gains a gate moves to the platform set by itself.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OS_GATE = /\bcfg(?:!|_attr)?\s*\([^\n]*?\b(?:windows|unix|target_os|target_family)\b|\bstd::os::(?:unix|windows)\b/;
const SYSTEM_ACCESS = /\bstd::(?:fs|process)\b|\buse\s+std::\{[^}]*\b(?:fs|process)\b/;
const APP_PACKAGE = 'ontology-atlas';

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
function packageName(manifest) {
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

/** Whether the crate at `directory` runs the same on every OS, by the rule in this file's header. */
export function isPortableCrate(directory) {
  const sources = rustFiles(path.join(directory, 'src'));
  const tests = ['tests', 'benches', 'examples'].flatMap((folder) => rustFiles(path.join(directory, folder)));
  if (anyFileMatches([...sources, ...tests], OS_GATE)) return false;
  return !anyFileMatches(sources, SYSTEM_ACCESS);
}

/** `{ portable, platform }`: package names, each workspace crate in exactly one, the app in `platform`. */
export function rustTestCrates(workspace) {
  const manifest = readFileSync(path.join(workspace, 'Cargo.toml'), 'utf8');
  const portable = [];
  const platform = [packageName(manifest)];
  if (platform[0] !== APP_PACKAGE) throw new Error(`the root package is ${platform[0]}, not ${APP_PACKAGE}`);
  for (const member of workspaceMembers(manifest)) {
    const directory = path.join(workspace, member);
    const name = packageName(readFileSync(path.join(directory, 'Cargo.toml'), 'utf8'));
    (isPortableCrate(directory) ? portable : platform).push(name);
  }
  return { portable: portable.sort(), platform: [platform[0], ...platform.slice(1).sort()] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const set = process.argv.slice(2).find((argument) => argument.startsWith('--set='))?.slice('--set='.length);
  if (set !== 'portable' && set !== 'platform') {
    console.error('usage: rust-test-crates.mjs --set=portable|platform');
    process.exit(2);
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const crates = rustTestCrates(path.join(root, 'src-tauri'))[set];
  console.log(crates.map((name) => `-p ${name}`).join(' '));
}

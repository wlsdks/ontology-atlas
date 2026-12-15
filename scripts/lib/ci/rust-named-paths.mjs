/**
 * Which workspace packages a file outside `src-tauri/` reaches: those whose Rust names its
 * repository path whole in a string literal that climbs out of the package
 * (`"../../../tests/fixtures/frontmatter-cases.json"`), read with `rust-impact.mjs`'s path rule.
 * CI's scan also takes a named folder above the file and a path that does not climb, which here
 * would mostly be test data (`"src/features"`, a connected repository's `".claude/settings.json"`);
 * `windows-beta-check.yml` still tests those. One scan of every Rust file per process.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { APP_PACKAGE, repositoryPathOf, rustTextOf } from '../../ci/rust-impact.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const PACKAGE_NAME = /^\[package\]\s*$[\s\S]*?^\s*name\s*=\s*"([^"]+)"/m;
const RUST_STRING = /"((?:[^"\\\n]|\\.)*)"/g;
const LEAVES_ITS_FOLDER = /^\/?(?:\.\.\/)+/;

let packagesByNamedPath = null;

function namedPathReaders() {
  const crates = readdirSync(`${ROOT}src-tauri/crates`).flatMap((folder) => {
    try {
      const name = PACKAGE_NAME.exec(readFileSync(`${ROOT}src-tauri/crates/${folder}/Cargo.toml`, 'utf8'))?.[1];
      return name ? [{ name, dir: `src-tauri/crates/${folder}` }] : [];
    } catch {
      return [];
    }
  });
  const textOf = rustTextOf(ROOT);
  const readers = new Map();
  for (const pkg of [...crates, { name: APP_PACKAGE, dir: 'src-tauri' }]) {
    for (const [, literal] of textOf(pkg).matchAll(RUST_STRING)) {
      const path = LEAVES_ITS_FOLDER.test(literal) ? repositoryPathOf(literal) : null;
      if (path) readers.set(path, [...new Set([...(readers.get(path) ?? []), pkg.name])]);
    }
  }
  return readers;
}

/** The packages whose Rust names `path` from outside their folder; none for a path in `src-tauri/`. */
export function rustReadersOf(path) {
  if (path.startsWith('src-tauri/')) return [];
  packagesByNamedPath ??= namedPathReaders();
  return packagesByNamedPath.get(path) ?? [];
}

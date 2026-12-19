/**
 * Which workspace packages a file outside `src-tauri/` reaches, by the rule CI's Rust plan uses
 * (`withSourceReads` in `rust-impact.mjs`), so a local run tests the packages CI would. One scan of
 * every Rust file per process.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { cratesOfPath, rustFilesOf, withSourceReads } from '../../ci/rust-impact.mjs';
import { packageName, workspaceMembers } from '../../ci/rust-test-crates.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

let graph = null;

/** Every workspace package with the repository paths its Rust reads, without running Cargo. */
export function rustReadGraph() {
  const manifest = (dir) => readFileSync(`${ROOT}${dir}/Cargo.toml`, 'utf8');
  const folders = ['src-tauri', ...workspaceMembers(manifest('src-tauri')).map((member) => `src-tauri/${member}`)];
  graph ??= withSourceReads({ packages: folders.map((dir) => ({ name: packageName(manifest(dir)), dir, deps: [] })) }, rustFilesOf(ROOT));
  return graph;
}

/** The packages whose Rust reads `path` from outside their folder; none for a path in `src-tauri/`. */
export function rustReadersOf(path) {
  if (path.startsWith('src-tauri/')) return [];
  const { crates = [], alone = [] } = cratesOfPath(path, rustReadGraph());
  return [...new Set([...crates, ...alone])];
}

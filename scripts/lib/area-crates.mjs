/**
 * The crates cut from the app crate: `kind = "area"` under `[package.metadata.atlas]`. What a check
 * holds of `src-tauri/src/` it holds of their sources too, so code that moves takes its checks with it.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const atlasTable = (manifest) => /^\[package\.metadata\.atlas\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(manifest)?.[1] ?? '';

export function isAreaManifest(manifest) {
  return /^\s*kind\s*=\s*"area"/m.test(atlasTable(manifest));
}

/** The area crate this one was cut from (`cut_from`), when its manifest states one. */
export function cutFrom(manifest) {
  return /^\s*cut_from\s*=\s*"([^"]*)"/m.exec(atlasTable(manifest))?.[1];
}

export function areaCrates(root) {
  const crates = path.join(root, 'src-tauri', 'crates');
  if (!existsSync(crates)) return [];
  return readdirSync(crates).sort().filter((name) => {
    const manifest = path.join(crates, name, 'Cargo.toml');
    return existsSync(manifest) && isAreaManifest(readFileSync(manifest, 'utf8'));
  });
}

/** What each part of an area was cut from, by the part's name. */
export function areaParts(root) {
  const manifest = (name) => readFileSync(path.join(root, 'src-tauri', 'crates', name, 'Cargo.toml'), 'utf8');
  return Object.fromEntries(areaCrates(root).map((name) => [name, cutFrom(manifest(name))]).filter(([, of]) => of !== undefined));
}

/** Matches a Rust source of the app crate or of one of `areas`. */
export function appSource(areas) {
  const cut = areas.length > 0 ? `|crates/(?:${areas.join('|')})/src` : '';
  return new RegExp(`^src-tauri/(?:src${cut})/.+\\.rs$`);
}

/**
 * The crates cut from the app crate: `kind = "area"` under `[package.metadata.atlas]`. What a check
 * holds of `src-tauri/src/` it holds of their sources too, so code that moves takes its checks with it.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

export function isAreaManifest(manifest) {
  const table = /^\[package\.metadata\.atlas\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(manifest)?.[1] ?? '';
  return /^\s*kind\s*=\s*"area"/m.test(table);
}

export function areaCrates(root) {
  const crates = path.join(root, 'src-tauri', 'crates');
  if (!existsSync(crates)) return [];
  return readdirSync(crates).sort().filter((name) => {
    const manifest = path.join(crates, name, 'Cargo.toml');
    return existsSync(manifest) && isAreaManifest(readFileSync(manifest, 'utf8'));
  });
}

/** Matches a Rust source of the app crate or of one of `areas`. */
export function appSource(areas) {
  const cut = areas.length > 0 ? `|crates/(?:${areas.join('|')})/src` : '';
  return new RegExp(`^src-tauri/(?:src${cut})/.+\\.rs$`);
}

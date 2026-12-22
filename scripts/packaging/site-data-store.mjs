/**
 * The `site-data` program's store of builds shared by every worktree of one clone
 * (`scripts/lib/program-store.mjs`, which says what a key covers and how a copy is checked), so a
 * fresh worktree whose sources match one another worktree built takes that program in well under a
 * second instead of a minute of CPU. `node scripts/packaging/build-site-data.mjs` restores before it
 * builds and stores after; its `--restore` and the Vitest global setup only restore.
 *
 * The store is `<git common dir>/atlas-site-data-programs/` and keeps the newest eight programs. CI
 * never uses it, and `OATLAS_SITE_DATA_STORE=0` turns it off.
 */
import { unshippedReleasePart } from '../lib/unshipped-release.mjs';
import { buildKey, restoreStored, storeBuilt, storeFolder } from '../lib/program-store.mjs';
import { SITE_DATA_CARGO_BUILD, siteDataBuildInputs, siteDataProgramPath } from './build-site-data.mjs';

const STORE = 'atlas-site-data-programs';

/**
 * The program's key: its build inputs by content, the Cargo command, the compiler and the Rust
 * flags (`buildKey`); null when the compiler cannot be asked.
 */
export function siteDataKey(root, { env = process.env, rustc } = {}) {
  const parts = [['cargo', SITE_DATA_CARGO_BUILD.join(' ')], unshippedReleasePart()];
  return buildKey(root, { program: siteDataProgramPath(root), inputs: siteDataBuildInputs(root), parts, env, rustc });
}

/** The clone's store, or null when CI or `OATLAS_SITE_DATA_STORE=0` keeps it out. */
export function siteDataStore(root, env = process.env) {
  if (env.CI || env.OATLAS_SITE_DATA_STORE === '0') return null;
  return storeFolder(root, STORE);
}

/** Places the stored program built from these sources: 'restored', or 'miss' so the caller builds. */
export function restoreSiteData(root, { env = process.env, store = siteDataStore(root, env), key } = {}) {
  if (!store) return 'miss';
  return restoreStored({ key: key ?? siteDataKey(root, { env }), store, placed: siteDataProgramPath(root) });
}

/** Stores the checkout's built program under `key`. Never throws. */
export function storeSiteData(root, key, store = siteDataStore(root)) {
  return storeBuilt({ key, store, placed: siteDataProgramPath(root) });
}

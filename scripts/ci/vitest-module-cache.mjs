import { mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Vitest keeps transformed modules in this folder between starts (`fsModuleCache`) and clears it
 * only when the lockfile changes, so it grows with every edit: about 200 MB after one full run, in
 * every worktree. A start that finds it above the limit empties it; the next run refills what it
 * reads, at the cost of one cold transform.
 */
export const MODULE_CACHE = fileURLToPath(new URL('../../node_modules/.experimental-vitest-cache', import.meta.url));
export const MODULE_CACHE_LIMIT_BYTES = 400 * 1024 * 1024;

function directoryBytes(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  let total = 0;
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) total += directoryBytes(path);
    else {
      try {
        total += statSync(path).size;
      } catch {
        // A file another run renamed or removed meanwhile weighs nothing.
      }
    }
  }
  return total;
}

/**
 * Empties `dir` when its files weigh more than `limit` bytes. The folder moves aside in one rename
 * and an empty one takes its place before the old one is removed, so a run already writing there
 * keeps a folder to write into.
 */
export function boundModuleCache(dir = MODULE_CACHE, limit = MODULE_CACHE_LIMIT_BYTES) {
  const bytes = directoryBytes(dir);
  if (bytes <= limit) return { bytes, cleared: false };
  const aside = `${dir}.cleared-${process.pid}-${Date.now()}`;
  try {
    renameSync(dir, aside);
  } catch {
    return { bytes, cleared: false };
  }
  mkdirSync(dir, { recursive: true });
  rmSync(aside, { recursive: true, force: true });
  return { bytes, cleared: true };
}

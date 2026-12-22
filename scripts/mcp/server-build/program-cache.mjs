/**
 * The MCP program's store of verified builds shared by every worktree of one clone
 * (`scripts/lib/program-store.mjs`, which says what the key covers and how a copy is checked), so a
 * worktree whose program sources match one already built takes that program instead of compiling it
 * again; agents open worktrees by the dozen.
 *
 * The key reads the launcher's build inputs (`serverBuildInputs`). The launcher still judges
 * freshness by modification time; a restored program is written now, so it is current against
 * sources whose content it was built from.
 *
 * The store is `<git common dir>/atlas-mcp-programs/` and keeps the newest `KEEP` programs. It
 * holds only verified `pnpm mcp:build-local` programs: a program that ships is always compiled.
 */
import { programPath, serverBuildInputs } from '../../../mcp/src/index.js';
import { buildKey, restoreStored, run, storeBuilt, storeFolder as sharedStoreFolder } from '../../lib/program-store.mjs';

export { KEEP } from '../../lib/program-store.mjs';

const STORE = 'atlas-mcp-programs';

/** The folder shared by this clone's worktrees, or null outside Git. */
export function storeFolder(checkout, git = run) {
  return sharedStoreFolder(checkout, STORE, git);
}

/** The program's key, or null when the compiler cannot be asked (then nothing is shared). */
export function programKey(checkout, { env = process.env, rustc = run } = {}) {
  const parts = [['profile', 'local']];
  return buildKey(checkout, { program: programPath(checkout), inputs: serverBuildInputs(checkout), parts, env, rustc });
}

/**
 * Places the stored program for this checkout's sources. Returns 'restored', or 'miss' when none is
 * stored, its checksum does not match, or the store cannot be read, so the caller builds.
 */
export function restoreProgram(checkout, { key = programKey(checkout), store = storeFolder(checkout) } = {}) {
  return restoreStored({ key, store, placed: programPath(checkout) });
}

/** Stores the placed program under `key` and keeps the newest `KEEP`. Never throws. */
export function storeProgram(checkout, key, { store = storeFolder(checkout) } = {}) {
  return storeBuilt({ key, store, placed: programPath(checkout) });
}

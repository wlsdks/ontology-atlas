/**
 * Puts a freshly built MCP program where the launcher and the app bundle look for it, replacing the
 * one an agent may be running. Windows refuses to delete or overwrite a running program but allows
 * renaming it, so the old one is moved aside to `<name>.replaced-<n>` and removed once nothing holds
 * it. An older moved-aside program that is still running keeps its name; the next one gets another
 * `<n>`, so two agent sessions open across rebuilds never block a build.
 */
import { readdirSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';

const MOVED_ASIDE_ATTEMPTS = 50;

/** Operations on the file system, replaceable in a test to simulate a locked file. */
const REAL = { list: readdirSync, remove: (file) => rmSync(file, { force: true }), rename: renameSync };

/** Moved-aside programs from earlier builds that can be removed now; the ones still running stay. */
function removeMovedAside(placed, fs) {
  const folder = path.dirname(placed);
  const prefix = `${path.basename(placed)}.replaced`;
  for (const name of fs.list(folder)) {
    if (!name.startsWith(prefix)) continue;
    try {
      fs.remove(path.join(folder, name));
    } catch {
      // Still running: a later build removes it.
    }
  }
}

/**
 * Renames `staging` over `placed`. Throws only when the old program can be neither deleted nor moved
 * aside, or the new one cannot take its place; the message says which and what to close.
 */
export function replacePlacedProgram(placed, staging, fs = REAL) {
  try {
    fs.remove(placed);
  } catch {
    let movedAside = false;
    for (let attempt = 0; attempt < MOVED_ASIDE_ATTEMPTS && !movedAside; attempt += 1) {
      const target = `${placed}.replaced${attempt === 0 ? '' : `-${attempt}`}`;
      try {
        fs.rename(placed, target);
        movedAside = true;
      } catch (error) {
        // A moved-aside program that is still running cannot be replaced; try another name.
        if (error?.code !== 'EBUSY' && error?.code !== 'EPERM' && error?.code !== 'EEXIST' && error?.code !== 'EACCES') throw error;
      }
    }
    if (!movedAside) throw new Error('the old program is in use and could not be moved aside; close the agents that started it and build again');
  }
  try {
    fs.rename(staging, placed);
  } catch (error) {
    throw new Error(`the new program could not be moved into place (${error?.code ?? error?.message}); close the agents that started the old one and build again`);
  }
  removeMovedAside(placed, fs);
}

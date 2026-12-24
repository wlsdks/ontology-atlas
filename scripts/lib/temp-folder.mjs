import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** A new temporary folder, removed when the process that asked for it ends. */
export function tempFolder(prefix) {
  const folder = mkdtempSync(path.join(realpathSync(tmpdir()), prefix));
  process.once('exit', () => {
    try {
      rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // A folder that stays is no failure of what the process did.
    }
  });
  return folder;
}

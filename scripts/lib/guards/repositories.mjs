// Reads which repository a folder belongs to and which branch is checked out there, from the files
// Git keeps, because starting Git would double a guard's time. Null means it cannot be read.

import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** What Git keeps for the checkout `folder` is in: its own Git folder, the one all worktrees share, and `HEAD`. */
function checkoutAt(folder) {
  if (folder === null) return null;
  try {
    let at = realpathSync(folder);
    while (!existsSync(path.join(at, '.git'))) {
      if (path.dirname(at) === at) return null;
      at = path.dirname(at);
    }
    const entry = path.join(at, '.git');
    const own = statSync(entry).isDirectory() ? entry : path.resolve(at, readFileSync(entry, 'utf8').replace(/^gitdir:\s*/, '').trim());
    const shared = path.join(own, 'commondir');
    const repository = existsSync(shared) ? path.resolve(own, readFileSync(shared, 'utf8').trim()) : own;
    return { own, repository: realpathSync(repository), head: readFileSync(path.join(own, 'HEAD'), 'utf8') };
  } catch {
    return null;
  }
}

/** The branch checked out in `folder`, unless `switched` (checkout to branch) already names a later one. */
export function branchAt(folder, switched) {
  const found = checkoutAt(folder);
  if (found === null) return null;
  return switched.has(found.own) ? switched.get(found.own) : (/^ref: refs\/heads\/(.+)$/m.exec(found.head)?.[1] ?? null);
}

/** Notes in `switched` that `folder` is on `branch` from here on; null when nobody knows which. */
export function noteSwitch(switched, folder, branch) {
  const found = checkoutAt(folder);
  if (found !== null) switched.set(found.own, branch);
}

/** Whether `folder` is known to belong to another repository than the one these guards protect. */
export function isElsewhere(folder) {
  const found = checkoutAt(folder);
  const ours = checkoutAt(fileURLToPath(new URL('../../..', import.meta.url)));
  return found !== null && ours !== null && found.repository !== ours.repository;
}

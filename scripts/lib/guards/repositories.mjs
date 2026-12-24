// Reads which repository a folder belongs to and which branch is checked out there, from the files
// Git keeps, because starting Git would double a guard's time. Null means it cannot be read.

import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The checkout these guards stand in; a folder nobody can name may be this one. */
export const THIS_CHECKOUT = fileURLToPath(new URL('../../..', import.meta.url));

/** The text of an ordinary file. Reading a named pipe would never end. */
function textOf(file) {
  if (!statSync(file).isFile()) throw new Error(`${file} is not a file`);
  return readFileSync(file, 'utf8');
}

/** What Git keeps for the checkout `folder` is in: its own Git folder, the one all worktrees share, and `HEAD`. */
function checkoutAt(folder) {
  try {
    let at = realpathSync(folder);
    while (!existsSync(path.join(at, '.git'))) {
      if (path.dirname(at) === at) return null;
      at = path.dirname(at);
    }
    const entry = path.join(at, '.git');
    const own = statSync(entry).isDirectory() ? entry : path.resolve(at, textOf(entry).replace(/^gitdir:\s*/, '').trim());
    const shared = path.join(own, 'commondir');
    const repository = existsSync(shared) ? path.resolve(own, textOf(shared).trim()) : own;
    return { own, repository: realpathSync(repository), head: textOf(path.join(own, 'HEAD')) };
  } catch {
    return null;
  }
}

/** Whether `folder` holds a file or folder of this name, so `git checkout <name>` restores it and switches nothing. */
export const holds = (folder, name) => existsSync(path.resolve(folder, name));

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
  const ours = checkoutAt(THIS_CHECKOUT);
  return found !== null && ours !== null && found.repository !== ours.repository;
}

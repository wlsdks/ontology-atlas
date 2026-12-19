/**
 * What the checkout held at one moment: every file Git would see, by content, with the commit it
 * stands on. The keys of browser and Rust passes are read from it before and after a run, so a file
 * changed in between keeps no pass. Git-ignored output is not in it; a key that needs some hashes
 * the bytes (`hashFolder`).
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { contentTree } from '../focused-checks-proof.mjs';

/** `files` maps each path to its mode and blob; `tree` and `head` identify the whole. */
export function createSnapshot({ root, files, tree, head }) {
  const folders = new Map();
  const paths = [...files.keys()].sort();
  const names = new Set(paths.flatMap((path) => {
    const parts = path.split('/');
    return parts.slice(1).map((_, index) => parts.slice(0, index + 1).join('/'));
  }));
  return {
    root, files, tree, head, paths,
    isFile: (path) => files.has(path),
    isFolder: (path) => names.has(path),
    /** A file's content; one Git does not see is read from the disk. */
    fileDigest: (path) => files.get(path) ?? diskDigest(join(root, path)),
    /** One digest of a folder's files, those under a folder in `except` left out; hashed once. */
    folderDigest(folder, except = []) {
      const key = [folder, ...except].join('\0');
      if (!folders.has(key)) {
        const hash = createHash('sha256');
        for (const path of paths) {
          if (!path.startsWith(`${folder}/`) || except.some((left) => path.startsWith(`${left}/`))) continue;
          hash.update(`${path}\0${files.get(path)}\0`);
        }
        folders.set(key, hash.digest('hex'));
      }
      return folders.get(key);
    },
  };
}

/** The checkout's snapshot, or null when Git cannot tell. About 1.3 s for 12,000 files. */
export function repositorySnapshot({ root = process.cwd(), spawn = spawnSync } = {}) {
  try {
    const tree = contentTree({ cwd: root, spawn });
    const options = { cwd: root, encoding: 'utf-8', maxBuffer: 256 * 1024 * 1024 };
    const listed = spawn('git', ['ls-tree', '-r', '-z', '--full-tree', tree], options);
    const head = spawn('git', ['rev-parse', 'HEAD'], options);
    if (listed.status !== 0 || head.status !== 0) return null;
    const files = new Map(listed.stdout.split('\0').filter(Boolean).map((line) => {
      const tab = line.indexOf('\t');
      return [line.slice(tab + 1), line.slice(0, tab)];
    }));
    return createSnapshot({ root, files, tree, head: head.stdout.trim() });
  } catch {
    return null;
  }
}

function diskDigest(file) {
  try { return createHash('sha256').update(readFileSync(file)).digest('hex'); } catch { return 'missing'; }
}

/** The bytes of every file under an absolute folder, names in `leave` aside; null when it holds none. */
export function hashFolder(folder, { leave = [] } = {}) {
  const hash = createHash('sha256');
  let count = 0;
  const walk = (relative) => {
    const entries = readdirSync(join(folder, relative), { withFileTypes: true });
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = relative ? `${relative}/${entry.name}` : entry.name;
      if (leave.includes(path)) continue;
      if (entry.isDirectory()) walk(path);
      else {
        count += 1;
        hash.update(`${path}\0${diskDigest(join(folder, path))}\0`);
      }
    }
  };
  try { walk(''); } catch { return null; }
  return count === 0 ? null : hash.digest('hex');
}

// Reads a folder from the disk for the program that holds one (`open-folder-program.mjs`). Apart from
// it, because a test that only sends files it made reads no disk, and its kept pass says so.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Every file under `root` with its time and bytes, for a caller that opens a folder on disk. Hidden
 * entries are left out: the app's walk never reads them.
 * @param {string} root
 * @returns {import("./open-folder-program.mjs").FolderFile[]}
 */
export function readFolderFiles(root) {
  const files = [];
  const walk = (relative) => {
    for (const entry of readdirSync(path.join(root, relative), { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const relativePath = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(relativePath);
      else if (entry.isFile()) {
        const full = path.join(root, relativePath);
        files.push({ relativePath, mtimeMs: Math.trunc(statSync(full).mtimeMs), content: readFileSync(full) });
      }
    }
  };
  walk("");
  return files;
}

/**
 * A folder of this repository as `readFolderFiles` reads it.
 * @param {string} relative
 */
export function readRepositoryFolderFiles(relative) {
  return readFolderFiles(path.join(import.meta.dirname, "../../..", relative));
}

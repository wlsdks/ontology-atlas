// Answers the app's file reads from the real repository plus the in-memory
// overlay, and refuses any path that would leave the repository.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { FAKE_ORGANIZATION_ROOT, FAKE_SOURCE_ROOT, FAKE_VAULT_ROOT, REPO, VAULT_DIR } from "./capture-context.mjs";

/** The roots a folder opens at; the overlay's files are theirs. */
const VAULT_ROOTS = new Set([FAKE_VAULT_ROOT, FAKE_ORGANIZATION_ROOT]);

/**
 * Maps a fake root plus relative path to a real path, refusing anything outside the repo. The
 * organization root has no real folder: `full` is null and only the overlay answers.
 */
export function realPath(root, relativePath = "") {
  const rel = String(relativePath ?? "").replace(/^\/+/, "").replace(/\/+$/, "");
  if (root === FAKE_ORGANIZATION_ROOT) return { full: null, rel };
  let base;
  if (root === FAKE_VAULT_ROOT) base = VAULT_DIR;
  else if (root === FAKE_SOURCE_ROOT) base = REPO;
  else throw new Error(`unknown root ${root}`);
  const full = path.resolve(base, rel);
  if (full !== REPO && !full.startsWith(REPO + path.sep)) throw new Error(`outside the repository: ${rel}`);
  return { full, rel };
}

/** Folders a real scan would never want from this checkout. */
const SKIP = new Set(["node_modules", ".next", "out", "output", ".git", "target", "coverage"]);

export function listDirectory(root, relativePath, overlay) {
  const { full, rel } = realPath(root, relativePath);
  const entries = new Map();
  const isDirectory = full !== null && existsSync(full) && statSync(full).isDirectory();
  if (isDirectory) {
    for (const name of readdirSync(full)) {
      if (SKIP.has(name)) continue;
      const kind = statSync(path.join(full, name)).isDirectory() ? "directory" : "file";
      entries.set(name, kind);
    }
  }
  if (VAULT_ROOTS.has(root)) {
    const prefix = rel ? `${rel}/` : "";
    for (const file of overlay.keys()) {
      if (!file.startsWith(prefix)) continue;
      const [name, child] = file.slice(prefix.length).split("/");
      if (name) entries.set(name, child ? "directory" : "file");
    }
  }
  if (!entries.size && !isDirectory) {
    throw new Error(`missing directory ${rel}`);
  }
  return [...entries].map(([name, kind]) => ({ name, kind }));
}

export function readText(root, relativePath, overlay) {
  const { full, rel } = realPath(root, relativePath);
  if (VAULT_ROOTS.has(root) && overlay.has(rel)) return overlay.get(rel);
  if (full !== null && existsSync(full) && statSync(full).isFile()) return readFileSync(full, "utf8");
  throw new Error(`missing ${rel}`);
}

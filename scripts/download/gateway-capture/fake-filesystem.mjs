// Answers the app's file reads from a real repository (this one unless told another) plus the
// in-memory overlay, and refuses any path that would leave the repository.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { ATLAS_REPOSITORY, FAKE_ORGANIZATION_ROOT, VAULT_PATH } from "./capture-context.mjs";

/** Whether a folder opens at `root`; the overlay's files are its. */
const isVaultRoot = (root, repository) => root === repository.vaultRoot || root === FAKE_ORGANIZATION_ROOT;

/**
 * Maps a fake root plus relative path to a real path, refusing anything outside the repo. The
 * organization root has no real folder: `full` is null and only the overlay answers.
 */
export function realPath(root, relativePath = "", repository = ATLAS_REPOSITORY) {
  const rel = String(relativePath ?? "").replace(/^\/+/, "").replace(/\/+$/, "");
  if (root === FAKE_ORGANIZATION_ROOT) return { full: null, rel };
  let base;
  if (root === repository.vaultRoot) base = path.join(repository.dir, VAULT_PATH);
  else if (root === repository.sourceRoot) base = repository.dir;
  else throw new Error(`unknown root ${root}`);
  const full = path.resolve(base, rel);
  if (full !== repository.dir && !full.startsWith(repository.dir + path.sep)) throw new Error(`outside the repository: ${rel}`);
  return { full, rel };
}

/** Folders a real scan would never want from this checkout. */
const SKIP = new Set(["node_modules", ".next", "out", "output", ".git", "target", "coverage"]);

export function listDirectory(root, relativePath, overlay, repository = ATLAS_REPOSITORY) {
  const { full, rel } = realPath(root, relativePath, repository);
  const entries = new Map();
  const isDirectory = full !== null && existsSync(full) && statSync(full).isDirectory();
  if (isDirectory) {
    for (const name of readdirSync(full)) {
      if (SKIP.has(name)) continue;
      const kind = statSync(path.join(full, name)).isDirectory() ? "directory" : "file";
      entries.set(name, kind);
    }
  }
  if (isVaultRoot(root, repository)) {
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

export function readText(root, relativePath, overlay, repository = ATLAS_REPOSITORY) {
  const { full, rel } = realPath(root, relativePath, repository);
  if (isVaultRoot(root, repository) && overlay.has(rel)) return overlay.get(rel);
  if (full !== null && existsSync(full) && statSync(full).isFile()) return readFileSync(full, "utf8");
  throw new Error(`missing ${rel}`);
}

/** The largest file the app's harness read takes (`harness_source/read.rs`). */
const HARNESS_TEXT_MAX_BYTES = 4 * 1024 * 1024;

/**
 * The repository as the app's agent-file scan meets it, for `scan_agent_files`: every path, with
 * the text only of a root file, a top-level folder's `AGENTS.md` and a file below a dot folder, the
 * only places the scan reads; the scan itself decides what it reads of them. An `.env` file is left
 * out, as the app never lists one; a file too large or not text is refused as the app refuses it.
 */
export function harnessTree(repository = ATLAS_REPOSITORY) {
  const tree = { files: {}, refused: {} };
  const walk = (relative) => {
    for (const entry of readdirSync(path.join(repository.dir, relative), { withFileTypes: true })) {
      if (SKIP.has(entry.name) || entry.name.startsWith(".env")) continue;
      const at = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(at);
      if (!entry.isFile()) continue;
      const read = !at.includes("/") || at.startsWith(".") || /^[^/]+\/AGENTS\.md$/.test(at);
      if (!read) {
        tree.files[at] = "";
        continue;
      }
      const bytes = readFileSync(path.join(repository.dir, at));
      tree.files[at] = "";
      if (bytes.length > HARNESS_TEXT_MAX_BYTES) tree.refused[at] = "harness-file-too-large";
      else if (bytes.includes(0)) tree.refused[at] = "harness-not-text";
      else tree.files[at] = bytes.toString("utf8");
    }
  };
  walk("");
  return tree;
}

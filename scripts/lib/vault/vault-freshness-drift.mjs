// Which vault nodes a change may leave stale: nodes whose `path:`/`elements:` reference a changed
// file but whose own `.md` was not touched. `pnpm checks:changed` and CI's gates lane print them.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { parseFrontmatter } from "../frontmatter-codec.mjs";

const ONTOLOGY_SLUG_PREFIXES = ["capabilities/", "domains/", "elements/", "documents/"];

function looksLikePath(value) {
  return (
    value.includes("/") ||
    value.endsWith(".ts") ||
    value.endsWith(".js") ||
    value.endsWith(".mjs") ||
    value.endsWith(".tsx") ||
    value.endsWith(".json")
  );
}

function isOntologySlug(value) {
  return ONTOLOGY_SLUG_PREFIXES.some((prefix) => value.startsWith(prefix));
}

function normalizePath(value) {
  return String(value ?? "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/\/+$/, "");
}

function pathMatches(changedFile, entryPath) {
  const changed = normalizePath(changedFile);
  const entry = normalizePath(entryPath);
  if (!changed || !entry) return false;
  return changed === entry || changed.startsWith(`${entry}/`);
}

/**
 * Which changed files are the vault's OWN `.md` docs (already updated in this
 * PR), mapped to their slug — `vaultDir/capabilities/foo.md` → `capabilities/foo`.
 *
 * @param {string[]} changedFiles  repo-relative changed file paths
 * @param {string} vaultDir  repo-relative vault root, e.g. "docs/ontology"
 * @returns {Set<string>}
 */
export function computeTouchedNodeSlugs(changedFiles, vaultDir) {
  const prefix = `${normalizePath(vaultDir)}/`;
  const touched = new Set();
  for (const raw of changedFiles || []) {
    const file = normalizePath(raw);
    if (!file.startsWith(prefix) || !file.endsWith(".md")) continue;
    touched.add(file.slice(prefix.length, -".md".length));
  }
  return touched;
}

/**
 * @param {Array<{slug: string, file: string, frontmatter: Record<string, unknown>}>} docs  `file` is repo-relative
 * @param {string[]} changedFiles  repo-relative changed files this PR touches
 * @returns {Array<{slug, file, kind, title, domain, matchedFiles: string[]}>}
 */
export function matchChangedFilesToVaultNodes(docs, changedFiles) {
  const changed = (changedFiles || []).map(normalizePath).filter(Boolean);
  if (changed.length === 0 || !Array.isArray(docs)) return [];

  const matches = [];
  for (const doc of docs) {
    const fm = doc?.frontmatter ?? {};
    const kind = typeof fm.kind === "string" ? fm.kind.trim() : "";
    if (!kind) continue;

    const matchedFiles = new Set();

    if (typeof fm.path === "string" && fm.path.trim()) {
      for (const cf of changed) {
        if (pathMatches(cf, fm.path)) matchedFiles.add(cf);
      }
    }

    if (Array.isArray(fm.elements)) {
      for (const element of fm.elements) {
        if (typeof element !== "string") continue;
        const entry = element.trim();
        if (!entry || !looksLikePath(entry) || isOntologySlug(entry)) continue;
        for (const cf of changed) {
          if (pathMatches(cf, entry)) matchedFiles.add(cf);
        }
      }
    }

    if (matchedFiles.size > 0) {
      matches.push({
        slug: String(doc.slug ?? "").trim(),
        file: normalizePath(doc.file),
        kind,
        title:
          (typeof fm.title === "string" && fm.title.trim()) ||
          (typeof fm.name === "string" && fm.name.trim()) ||
          String(doc.slug ?? ""),
        domain: typeof fm.domain === "string" ? fm.domain : "",
        matchedFiles: [...matchedFiles].sort(),
      });
    }
  }

  matches.sort((a, b) => a.slug.localeCompare(b.slug));
  return matches;
}

/**
 * Full freshness-drift computation for a PR: nodes whose referenced source
 * changed in this PR, but whose own `.md` did not.
 *
 * @param {object} args
 * @param {Array<{slug, file, frontmatter}>} args.docs
 * @param {string[]} args.changedFiles
 * @param {string} args.vaultDir
 * @returns {{ staleNodes: Array, touchedNodeSlugs: string[], matchedTotal: number }}
 */
export function computeVaultFreshnessDrift({ docs, changedFiles, vaultDir }) {
  const touchedNodeSlugs = computeTouchedNodeSlugs(changedFiles, vaultDir);
  const vaultPrefix = `${normalizePath(vaultDir)}/`;
  // Only match non-vault-doc changed files against path:/elements: — the
  // vault's own .md files are not "source" the frontmatter would reference.
  const codeChanges = (changedFiles || [])
    .map(normalizePath)
    .filter((f) => f && !f.startsWith(vaultPrefix));

  const matches = matchChangedFilesToVaultNodes(docs, codeChanges);
  const staleNodes = matches.filter((m) => !touchedNodeSlugs.has(m.slug));

  return {
    staleNodes,
    touchedNodeSlugs: [...touchedNodeSlugs].sort(),
    matchedTotal: matches.length,
  };
}

/** Every note of a vault with its frontmatter; a folder that is not there has none. O(notes). */
export function readVaultDocs(vaultDir, repoRoot) {
  if (!existsSync(vaultDir) || !statSync(vaultDir).isDirectory()) return [];
  return readdirSync(vaultDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => !relative(vaultDir, file).split(sep).some((part) => part.startsWith(".")))
    .map((file) => {
      const { frontmatter } = parseFrontmatter(readFileSync(file, "utf-8"));
      return { slug: String(frontmatter.slug ?? "").trim() || file, file: relative(repoRoot, file), frontmatter };
    });
}

/**
 * `text` kept to one line: a name or a field of a note is whoever wrote it, and a line of its own that
 * starts with `::` is a command to GitHub's runner.
 */
export function oneLine(text) {
  return String(text).replace(/[\p{Cc}\u2028\u2029]/gu, "?");
}

/** One line per node that may go stale: the file to edit and what changed under it. */
export function staleNodeLines(staleNodes) {
  return staleNodes.map(({ file, matchedFiles: [first, ...more] }) => oneLine(`${file} (${first}${more.length > 0 ? ` and ${more.length} more` : ""})`));
}

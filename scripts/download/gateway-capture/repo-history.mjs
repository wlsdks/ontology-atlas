// What `git log` and friends say about a shown repository (this one unless told another), shaped the
// way the desktop app's native commands answer.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { ATLAS_REPOSITORY, sha256 } from "./capture-context.mjs";

function git(repository, ...gitArgs) {
  return execFileSync("git", ["-C", repository.dir, ...gitArgs], { encoding: "utf8", maxBuffer: 64 << 20 });
}

const STATUS = { A: "added", M: "modified", D: "deleted", R: "renamed" };

export function changeEntry(repoPath, code, previous) {
  const vaultPath = repoPath.replace(/^docs\/ontology\//, "");
  const slug = vaultPath.replace(/\.md$/, "");
  const folder = slug.includes("/") ? slug.split("/")[0] : null;
  const kind = folder ? folder.replace(/s$/, "") : slug === "ontology-atlas" ? "project" : null;
  return {
    path: vaultPath,
    status: STATUS[code[0]] ?? "modified",
    kind,
    slug,
    renamedFrom: previous ? previous.replace(/^docs\/ontology\//, "") : null,
  };
}

export function relativeTime(iso) {
  const days = Math.round((Date.parse("2026-09-24T09:00:00Z") - Date.parse(iso)) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  const weeks = Math.round(days / 7);
  return weeks === 1 ? "1 week ago" : `${weeks} weeks ago`;
}

const NODE_SLUG = /^[a-z0-9][a-z0-9/-]*$/;
const REVISION = /^[0-9a-f]{40}$/;

/** A concept's commits newest first, as the desktop app's `vault_node_revisions` lists them. */
export function nodeRevisions(slug, maxRevisions, repository = ATLAS_REPOSITORY) {
  if (!NODE_SLUG.test(slug)) return [];
  const count = Number.isInteger(maxRevisions) && maxRevisions > 0 ? maxRevisions : 8;
  return git(repository, "log", `-n${count}`, "--pretty=format:%H %cI", "--no-renames", "--", `docs/ontology/${slug}.md`)
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => {
      const [revision, isoTime] = line.trim().split(" ");
      return { slug, isoTime, revision };
    });
}

export function nodeRevisionContent(slug, revision, repository = ATLAS_REPOSITORY) {
  if (!NODE_SLUG.test(slug) || !REVISION.test(revision)) return null;
  try {
    return git(repository, "show", `${revision}:docs/ontology/${slug}.md`);
  } catch {
    return null;
  }
}

export function gitHistory(limit, onlyPath, repository = ATLAS_REPOSITORY) {
  const pathspec = onlyPath ? `docs/ontology/${onlyPath}` : "docs/ontology";
  const raw = git(
    repository,
    "log",
    `-n${limit ?? 50}`,
    "--name-status",
    "--format=%x1e%H%x1f%h%x1f%s%x1f%cI",
    "--",
    pathspec,
  );
  return raw
    .split("\x1e")
    .filter((block) => block.trim())
    .map((block) => {
      const [head, ...lines] = block.split("\n");
      const [hash, shortHash, subject, isoTime] = head.split("\x1f");
      const files = lines
        .filter((line) => line.trim())
        .map((line) => {
          const [code, first, second] = line.split("\t");
          const target = second ?? first;
          if (!target.startsWith("docs/ontology/")) return null;
          return changeEntry(target, code, second ? first : null);
        })
        .filter(Boolean);
      return { shortHash, hash, subject, relativeTime: relativeTime(isoTime), isoTime, files };
    });
}

export function commitDiff(hash, repository = ATLAS_REPOSITORY) {
  const diff = git(repository, "show", "--format=", hash, "--", "docs/ontology");
  const files = git(repository, "show", "--format=", "--name-status", hash, "--", "docs/ontology")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => {
      const [code, first, second] = line.split("\t");
      return changeEntry(second ?? first, code, second ? first : null);
    });
  return { count: files.length, files, diff: diff.slice(0, 200_000), truncated: diff.length > 200_000 };
}

/**
 * Each path's last commit. With `sourcesAsOf`, a source path (not under `docs/ontology`) answers its
 * last commit at or before that moment: the code as it stood then, the Codebase door's before state.
 */
export function lastChange(repoPaths, vaultPaths, { sourcesAsOf = null, repository = ATLAS_REPOSITORY } = {}) {
  const out = [];
  const probe = (repoPath, reported) => {
    const full = path.join(repository.dir, repoPath);
    const exists = existsSync(full);
    let lastChangedAt = null;
    let lastCommit = null;
    const until = sourcesAsOf && repoPath === reported ? [`--until=${sourcesAsOf}`] : [];
    try {
      const last = git(repository, "log", "-1", "--format=%cI %H", ...until, "--", repoPath).trim();
      if (last) [lastChangedAt, lastCommit] = last.split(" ");
    } catch {
      // A path Git cannot walk stays undated.
    }
    out.push({ path: reported, exists, isDir: exists && statSync(full).isDirectory(), lastChangedAt, lastCommit });
  };
  for (const repoPath of repoPaths ?? []) probe(repoPath, repoPath);
  for (const vaultPath of vaultPaths ?? []) probe(`docs/ontology/${vaultPath}`, vaultPath);
  return out;
}

/**
 * Each cited file as its document's commit held it and as it is now, so the app can tell a change in
 * comments, imports or layout from one in the code, as `git_evidence_text_pairs` answers.
 */
export function evidenceTextPairs(pairs, repository = ATLAS_REPOSITORY) {
  const read = (text) => {
    try {
      return text();
    } catch {
      return null;
    }
  };
  return (pairs ?? []).map(({ path: file, commit }) => ({
    path: file,
    commit,
    before: read(() => git(repository, "show", `${commit}:${file}`)),
    after: read(() => readFileSync(path.join(repository.dir, file), "utf8")),
  }));
}

export function changeBriefing(startEpoch, endEpoch, repository = ATLAS_REPOSITORY) {
  const raw = git(
    repository,
    "log",
    "--first-parent",
    "--diff-merges=first-parent",
    "--name-only",
    "--format=%x1e%H%x1f%ct%x1f%s%x1f%B%x1f",
    `--since-as-filter=@${startEpoch - 1}`,
    `--until=@${endEpoch - 1}`,
    "HEAD",
    "--",
  );
  const commits = raw
    .split("\x1e")
    .filter((block) => block.trim())
    .map((block) => {
      const [hash, committed, subject, message, rest] = block.split("\x1f");
      return {
        hash,
        subject,
        message: message.trim(),
        messageComplete: true,
        committedAt: new Date(Number(committed) * 1000).toISOString(),
        paths: rest.split("\n").filter((line) => line.trim()),
      };
    });
  const head = git(repository, "rev-parse", "HEAD").trim();
  const tip = commits[0]?.hash ?? null;
  const base = tip ? git(repository, "rev-parse", `${commits.at(-1).hash}^`).trim() : null;
  return {
    status: "measured",
    sourceRoot: repository.sourceRoot,
    snapshot: sha256(`${head}:${startEpoch}:${endEpoch}`),
    head,
    base,
    tip,
    commits,
    netPaths: tip ? git(repository, "diff", "--name-only", base, tip).split("\n").filter(Boolean) : null,
    limit: 200,
    partialReasons: [],
  };
}

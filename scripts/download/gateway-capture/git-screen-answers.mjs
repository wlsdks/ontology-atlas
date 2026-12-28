// What the Git screen asks of a shown repository, read from its real Git and shaped as Rust answers
// it (recorded in `tests/fixtures/git-screen/`). It covers what a picture's repository holds: plain
// text files, no conflict, nothing staged. Anything else fails the run instead of drawing a guess.
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

import { sha256, VAULT_PATH } from "./capture-context.mjs";

const COMMIT_FORMAT = "%H%x00%h%x00%an%x00%ae%x00%cI%x00%P%x00%s%x00%b%x00%D";
const CHANGES = { A: "added", M: "modified", D: "deleted" };

const git = (repository, ...args) =>
  execFileSync("git", ["-C", repository.dir, ...args], { encoding: "utf8", maxBuffer: 64 << 20 });

/** A document's title and kind, as its front matter says them; `null` for any other file. */
function documentOf(file, text) {
  if (!file.startsWith(`${VAULT_PATH}/`) || !file.endsWith(".md")) return null;
  const field = (name) => new RegExp(`^${name}: *(.+)$`, "m").exec(text)?.[1].replaceAll('"', "") ?? null;
  return { kind: field("kind"), title: field("title") };
}

/** The uncommitted files in the order they are drawn: the folder's documents, then the others by folder. */
function changedFiles(repository) {
  const rows = git(repository, "status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames").split("\0").filter(Boolean);
  const files = rows.map((row) => {
    const [code, file] = [row.slice(0, 2), row.slice(3)];
    const change = { "??": "added", " M": "modified" }[code];
    if (!change) throw new Error(`git screen: no picture holds a file whose status is ${JSON.stringify(code)}`);
    return { path: file, change };
  });
  const rank = ({ path: file }) => (file.startsWith(`${VAULT_PATH}/`) ? 0 : file.includes("/") ? 1 : 2);
  return files.sort((a, b) => rank(a) - rank(b) || (a.path < b.path ? -1 : 1));
}

function patchOf(repository, { path: file, change }, commit) {
  if (commit) return git(repository, "show", "--format=", "--no-ext-diff", "--no-renames", commit, "--", file);
  if (change === "modified") return git(repository, "diff", "--no-ext-diff", "--", file);
  const lines = readFileSync(path.join(repository.dir, file), "utf8").replace(/\n$/, "").split("\n");
  return `@@ -0,0 +1,${lines.length} @@\n${lines.map((line) => `+${line}`).join("\n")}\n`;
}

const whole = (text) => [{ marked: false, text }];

/** Where two lists hold the same words, as pairs of places: their longest common sequence. */
function sameWords(a, b) {
  const longest = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      longest[i][j] = a[i] === b[j] ? longest[i + 1][j + 1] + 1 : Math.max(longest[i + 1][j], longest[i][j + 1]);
    }
  }
  const pairs = [];
  for (let [i, j] = [0, 0]; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) pairs.push([i++, j++]);
    else if (longest[i + 1][j] >= longest[i][j + 1]) i += 1;
    else j += 1;
  }
  return pairs;
}

/**
 * Two lines with their changed words apart, by the app's rule (`src-tauri/crates/shown-changes/src/passages/words.rs`):
 * up to two kept words between two edits belong to the edit, and two lines that keep under a third
 * of their words are not marked.
 */
function marks(before, after) {
  const words = (text) => text.match(/[\p{L}\p{N}_]+|\s+|./gu) ?? [];
  const wordsIn = (pieces) => pieces.filter((piece) => /[\p{L}\p{N}]/u.test(piece)).length;
  const [a, b] = [words(before), words(after)];
  const stretches = [];
  let [i, j] = [0, 0];
  const add = (kept, toA, toB) => {
    if (toA > i || toB > j) stretches.push({ kept, old: a.slice(i, toA), new: b.slice(j, toB) });
    [i, j] = [toA, toB];
  };
  for (const [atA, atB] of sameWords(a, b)) {
    add(false, atA, atB);
    const last = stretches.at(-1);
    if (last?.kept) {
      last.old.push(a[atA]);
      last.new.push(b[atB]);
      [i, j] = [atA + 1, atB + 1];
    } else add(true, atA + 1, atB + 1);
  }
  add(false, a.length, b.length);
  const joined = [];
  stretches.forEach((stretch, index) => {
    const isInside = index > 0 && index < stretches.length - 1;
    const kept = stretch.kept && !(isInside && wordsIn(stretch.old) <= 2);
    const last = joined.at(-1);
    if (last && last.kept === kept) {
      last.old.push(...stretch.old);
      last.new.push(...stretch.new);
    } else joined.push({ ...stretch, kept });
  });
  const kept = joined.filter((stretch) => stretch.kept).reduce((sum, stretch) => sum + wordsIn(stretch.old), 0);
  if (kept === 0 || kept * 3 < Math.min(wordsIn(a), wordsIn(b))) return [whole(before), whole(after)];
  const side = (name) => joined.map((stretch) => ({ marked: !stretch.kept, text: stretch[name].join("") })).filter(({ text }) => text !== "");
  return [side("old"), side("new")];
}

/** A patch as the lines the screen draws, with a gap between two places. */
function drawnLines(patch) {
  const lines = [];
  let removed = [];
  let added = [];
  let [oldLine, newLine] = [0, 0];
  const settle = () => {
    const pairs = removed.map((line, index) => (added[index] ? marks(line.text, added[index].text) : null));
    removed.forEach(({ text, at }, index) => lines.push({ kind: "removed", new: null, old: at, pieces: pairs[index]?.[0] ?? whole(text) }));
    added.forEach(({ text, at }, index) => lines.push({ kind: "added", new: at, old: null, pieces: pairs[index]?.[1] ?? whole(text) }));
    [removed, added] = [[], []];
  };
  let inside = false;
  for (const line of patch.replace(/\n$/, "").split("\n")) {
    const place = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (place) {
      settle();
      if (inside) lines.push({ kind: "gap", new: null, old: null, pieces: [] });
      inside = true;
      [oldLine, newLine] = [Number(place[1]), Number(place[2])];
    } else if (!inside || line.startsWith("\\")) {
      continue;
    } else if (line.startsWith("-")) {
      removed.push({ text: line.slice(1), at: oldLine++ });
    } else if (line.startsWith("+")) {
      added.push({ text: line.slice(1), at: newLine++ });
    } else {
      settle();
      lines.push({ kind: "same", new: newLine++, old: oldLine++, pieces: whole(line.slice(1)) });
    }
  }
  settle();
  return lines;
}

const count = (lines, kind) => lines.filter((line) => line.kind === kind).length;

export function repositoryChanges(repository) {
  const rows = changedFiles(repository).map((file) => {
    const full = path.join(repository.dir, file.path);
    const text = readFileSync(full, "utf8");
    const lines = drawnLines(patchOf(repository, file, null));
    return {
      ...file,
      oldPath: null,
      stamp: sha256(text),
      kind: "text",
      document: documentOf(file.path, text),
      added: count(lines, "added"),
      removed: count(lines, "removed"),
      bytes: statSync(full).size,
      target: null,
      submodule: null,
      staged: "none",
      startsTicked: true,
      leftOut: null,
      noTick: null,
      canDiscard: true,
      folded: false,
    };
  });
  return {
    branch: git(repository, "branch", "--show-current").trim(),
    head: git(repository, "rev-parse", "HEAD").trim(),
    detached: false,
    hooks: { commit: false, prePush: false },
    lock: null,
    operation: null,
    rows,
    total: rows.length,
    tookMs: 40,
  };
}

export const changedFileCount = (repository) => changedFiles(repository).length;

export function fileLines(repository, { commit, files }) {
  const changes = commit ? [] : changedFiles(repository);
  return files.map(({ path: file }) => {
    const lines = drawnLines(patchOf(repository, commit ? { path: file } : changes.find((row) => row.path === file), commit));
    const changed = count(lines, "added") + count(lines, "removed");
    const stamp = commit ? null : sha256(readFileSync(path.join(repository.dir, file), "utf8"));
    return { path: file, stamp, changed, shown: changed, content: { form: "lines", lines } };
  });
}

function commits(repository, ...range) {
  const raw = git(repository, "log", "-z", `--format=${COMMIT_FORMAT}`, ...range).split("\0");
  const fields = COMMIT_FORMAT.split("%x00").length;
  return Array.from({ length: Math.floor(raw.length / fields) }, (_, index) => {
    const [hash, shortHash, author, authorEmail, isoTime, parents, subject, body, refs] = raw.slice(index * fields, (index + 1) * fields);
    const merge = parents.includes(" ");
    const tags = refs.split(", ").filter((name) => name.startsWith("tag: ")).map((name) => name.slice("tag: ".length));
    return { hash, shortHash, author, authorEmail, isoTime, merge, brought: null, broughtBy: null, pullRequestTitle: null, tags, subject, body: body.trim() };
  });
}

/** Two hundred at a time, as Rust reads them; a picture searches nothing. */
export function repositoryHistory(repository, { from, skip }) {
  const start = from ?? git(repository, "rev-parse", "HEAD").trim();
  const read = commits(repository, "-201", "--first-parent", `--skip=${skip ?? 0}`, start).map(({ authorEmail: _email, body: _body, ...row }) => ({
    ...row,
    brought: row.merge ? Number(git(repository, "rev-list", "--count", "--no-merges", `${row.hash}^1..${row.hash}`)) : null,
  }));
  return { commits: read.slice(0, 200), from: start, more: read.length > 200 };
}

export function mergedCommits(repository, { merge, skip }) {
  const read = commits(repository, "-201", "--no-merges", `--skip=${skip ?? 0}`, `${merge}^1..${merge}`).map(({ authorEmail: _email, body: _body, ...row }) => row);
  return { commits: read.slice(0, 200), more: read.length > 200 };
}

/** How many files each of `hashes` changed against its first parent. */
export function changedFileCounts(repository, hashes) {
  const filesOf = (hash) => git(repository, "show", "--first-parent", "--diff-merges=first-parent", "--format=", "--name-only", hash).split("\n").filter(Boolean);
  return Object.fromEntries(hashes.map((hash) => [hash, filesOf(hash).length]));
}

export function repositoryCommit(repository, hash) {
  const [commit] = commits(repository, "-1", hash);
  const changed = git(repository, "show", "--format=", "--name-status", "--no-renames", hash).split("\n").filter(Boolean);
  const paths = changed.map((row) => {
    const [code, file] = row.split("\t");
    const lines = drawnLines(patchOf(repository, { path: file }, hash));
    return { path: file, oldPath: null, change: CHANGES[code], added: count(lines, "added"), removed: count(lines, "removed"), secret: false };
  });
  return { ...commit, bodyCut: false, coAuthors: [], parentNotFetched: false, paths };
}

/** Where the shown branch stands beside `origin/main`; a repository without one shows neither side. */
export function branchFacts(repository) {
  const followed = git(repository, "for-each-ref", "--format=%(refname)", "refs/remotes/origin/main").trim() !== "";
  const aheadHashes = followed ? git(repository, "rev-list", "origin/main..HEAD").split("\n").filter(Boolean) : [];
  const head = git(repository, "rev-parse", "HEAD").trim();
  return {
    ahead: aheadHashes.length,
    upstreamHash: followed ? git(repository, "rev-parse", "origin/main").trim() : undefined,
    aheadHashes,
    aheadIdsCut: false,
    aheadInFolder: aheadHashes.length,
    aheadWithoutMerges: aheadHashes.length,
    behind: 0,
    detached: false,
    hasOrigin: true,
    headHash: head,
    headShortHash: git(repository, "rev-parse", "--short", "HEAD").trim(),
    operation: null,
    uncompared: [],
  };
}

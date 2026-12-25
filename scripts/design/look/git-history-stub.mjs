// For a look at a vault inside a Git repository: answers the app's evidence walk and the commit
// subjects Recheck groups by from that repository's real history, read once in Node, so a look at
// `--vault=docs/ontology` shows the concepts the installed app would list as changed.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { citedPaths } from "./cited-paths.mjs";

/** The app's walk reads this many commits that touch the asked paths (`DATING_WINDOW_COMMITS`). */
const WINDOW_COMMITS = 3000;
const RECORD = "\u0001";
const FIELD = "\u001f";

function git(cwd, args) {
  return execFileSync("git", ["-c", "core.quotepath=false", ...args], { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}

/** The repository holding `directory` and the vault's place in it, or `null` outside Git. */
function repositoryOf(directory) {
  try {
    const root = git(directory, ["rev-parse", "--show-toplevel"]).trim();
    const prefix = path.relative(root, directory).split(path.sep).join("/");
    return { root, prefix: prefix ? `${prefix}/` : "" };
  } catch {
    return null;
  }
}

const DEFAULT_BRANCH = "main";

/** The branch the repository stands on; a detached one is answered as a work branch, so a press can be looked at. */
const checkedOut = (root) => git(root, ["branch", "--show-current"]).trim() || "look";

/** Where the checkout left the default branch, or `null` where it adds no commit to it. */
function leftDefaultAt(root) {
  try {
    const base = git(root, ["merge-base", DEFAULT_BRANCH, "HEAD"]).trim();
    return base === git(root, ["rev-parse", "HEAD"]).trim() ? null : base;
  } catch {
    return null;
  }
}

/** The newest commit in the window that touched each path, a folder by any file below it. O(commits × files × folders). */
function readHistory(root, prefix, files) {
  const documents = Object.keys(files).map((relative) => ({ key: relative, repoPath: `${prefix}${relative}`, document: true }));
  const cited = citedPaths(Object.values(files)).map((repoPath) => ({ key: repoPath, repoPath: repoPath.replace(/\/$/, ""), document: false }));
  const wanted = [...documents, ...cited].map((entry) => {
    const onDisk = path.join(root, entry.repoPath);
    const exists = existsSync(onDisk);
    return { ...entry, exists, isDir: exists && statSync(onDisk).isDirectory() };
  });
  const exact = new Map(wanted.filter((entry) => !entry.isDir).map((entry) => [entry.repoPath, entry]));
  const folders = wanted.filter((entry) => entry.isDir);
  const dated = new Map();
  const subjects = {};
  const commits = [];
  const log = git(root, ["log", `--max-count=${WINDOW_COMMITS}`, `--format=${RECORD}%H${FIELD}%cI${FIELD}%s${FIELD}%B${FIELD}`, "--name-only", "--", ...wanted.map((entry) => entry.repoPath)]);
  for (const record of log.split(RECORD).slice(1)) {
    const [commit, committedAt, subject, message, listed] = record.split(FIELD);
    const names = listed.split("\n");
    subjects[commit] = { subject, committedAt };
    commits.push({ commit, names: new Set(names), change: { commit, committedAt, subject, breaking: /BREAKING[ -]CHANGE/.test(message), reverts: message.includes("This reverts commit") } });
    for (const name of names) {
      if (!name) continue;
      const entry = exact.get(name);
      if (entry && !dated.has(entry)) dated.set(entry, { commit, committedAt });
      for (const folder of folders) if (!dated.has(folder) && name.startsWith(`${folder.repoPath}/`)) dated.set(folder, { commit, committedAt });
    }
  }
  const changes = { documents: {}, cited: {} };
  for (const entry of wanted) {
    const date = dated.get(entry);
    changes[entry.document ? "documents" : "cited"][entry.key] = { exists: entry.exists, isDir: entry.isDir, lastChangedAt: date?.committedAt ?? null, lastCommit: date?.commit ?? null };
  }
  /** By document, the changes above its own last commit that touched a file it names; not those its elements name. */
  const since = Object.fromEntries(Object.entries(files).map(([relative, text]) => {
    const at = commits.findIndex(({ commit }) => commit === changes.documents[relative].lastCommit);
    const cites = citedPaths([text]);
    return [relative, commits.slice(0, Math.max(0, at)).flatMap(({ names, change }) => {
      const path = cites.find((file) => names.has(file));
      return path ? [{ change, path }] : [];
    })];
  }));
  const uncommitted = git(root, ["diff", "--name-only", "HEAD", "--", ...documents.map((entry) => entry.repoPath)]).split("\n").filter(Boolean).map((name) => name.slice(prefix.length));
  return { changes, uncommitted, since, subjects, cited: readCitedCode(root, files, changes.documents), diffs: readDiffs(root, since, changes.documents), head: git(root, ["rev-parse", "HEAD"]).trim(), branch: checkedOut(root) };
}

const LINE_CITE = /([\w./@$+-]+\.\w+):L(\d+)(?:-L?(\d+))?/g;

/** One hunk of `patch`, which holds the whole file, cut to the lines `start` to `end` of its old side. O(lines). */
function cutToLines(patch, start, end) {
  const body = patch.slice(patch.indexOf("\n@@") + 1).split("\n").slice(1, -1);
  let before = 1;
  let now = 1;
  let nowStart = null;
  const kept = [];
  for (const line of body) {
    const isAdded = line.startsWith("+");
    if (before >= start && (before <= end || (isAdded && before === end + 1 && kept.at(-1)?.[0] !== " "))) {
      nowStart ??= now;
      kept.push(line);
    }
    if (!isAdded) before += 1;
    if (!line.startsWith("-")) now += 1;
  }
  const count = (mark) => kept.filter((line) => line.startsWith(mark)).length;
  const [removed, added] = [count("-"), count("+")];
  return { patch: `@@ -${start},${kept.length - added} +${nowStart ?? now},${kept.length - removed} @@\n${kept.join("\n")}\n`, changed: removed, added: Math.max(0, added - removed) };
}

/** A stand-in for the app's `cited_code` (`src-tauri/crates/document-recheck/src/recheck/cited.rs`) that follows no renamed file: each cited line range at the document's last commit beside the same lines now. */
function readCitedCode(root, files, documents) {
  const patches = new Map();
  const patchSince = (commit, file) => {
    const key = `${commit}:${file}`;
    if (!patches.has(key)) patches.set(key, git(root, ["diff", "-w", "--no-ext-diff", "--no-textconv", "-U1000000", commit, "HEAD", "--", file]));
    return patches.get(key);
  };
  return Object.fromEntries(Object.entries(files).map(([document, text]) => {
    const { lastCommit, lastChangedAt } = documents[document];
    const body = text.replace(/^---\n[\s\S]*?\n---\n/, "");
    const cites = lastCommit === null ? [] : [...new Map([...body.matchAll(LINE_CITE)].map((cite) => [cite[0], cite])).values()];
    const places = cites.map(([, file, start, end = start]) => {
      const lines = { path: file, start: Number(start), end: Number(end), pathNow: existsSync(path.join(root, file)) ? file : null, refused: false };
      const patch = patchSince(lastCommit, file);
      return { ...lines, removedBy: null, ...(patch === "" ? { changed: 0, added: 0, patch: sameLines(root, file, lines) } : cutToLines(patch, lines.start, lines.end)) };
    });
    const says = body.replace(/^\s*#.*\n+/, "").split(/^#/m)[0].replace(/\s*\([^()]*:L\d+[^()]*\)/g, "").replace(/\*\*|`/g, "").trim();
    return [document, { document, says: says || null, comparedAt: lastChangedAt, places }];
  }));
}

/** The cited lines of a file nobody changed, as a hunk that changes nothing. */
function sameLines(root, file, { start, end }) {
  const kept = readFileSync(path.join(root, file), "utf8").split("\n").slice(start - 1, end);
  return `@@ -${start},${kept.length} +${start},${kept.length} @@\n${kept.map((line) => ` ${line}\n`).join("")}`;
}

/** Lines of one file's change a look keeps. */
const DIFF_LINES = 400;

/** What each file a document names went through since that document's last commit, by that commit and file. */
function readDiffs(root, since, documents) {
  const wanted = Object.entries(since).flatMap(([document, listed]) => [...new Set(listed.map(({ path: file }) => file))].map((file) => [documents[document].lastCommit, file]));
  return Object.fromEntries(wanted.map(([commit, file]) => [`${commit}:${file}`, git(root, ["diff", "--no-ext-diff", "--no-textconv", commit, "HEAD", "--", file]).split("\n").slice(0, DIFF_LINES).join("\n")]));
}

const CODE_FILE = /\.(?:[cm]?[jt]sx?|rs|py|go|java|kt|swift|rb|cs|cpp|c|h)$/;
const NOT_PRODUCT_CODE = /(?:^|\/)(?:tests?|docs|__tests__)\/|\.(?:test|spec)\./;
/** Works on the line of merges a look goes back over. */
const WORKS_READ = 50;

/** A stand-in for the app's `last_work` (`src-tauri/crates/git-history/src/briefing/last_work.rs`): the commits the branch adds, else the newest first-parent commit that changed a code file, by name alone. */
function readLastWork(root) {
  const left = leftDefaultAt(root);
  const works = git(root, ["log", "--first-parent", `--max-count=${WORKS_READ}`, "--format=%H"]).split("\n").filter(Boolean);
  for (const [passedOver, tip] of works.entries()) {
    const isAhead = left !== null && passedOver === 0;
    const base = isAhead ? left : git(root, ["rev-list", "--parents", "-n", "1", tip]).trim().split(" ")[1];
    if (!base) break;
    const files = git(root, ["diff", "--numstat", "--no-renames", base, tip]).split("\n").filter(Boolean).map((line) => {
      const [added, removed, name] = line.split("\t");
      return { path: name, lines: { added: Number(added) || 0, removed: Number(removed) || 0 } };
    }).filter((file) => CODE_FILE.test(file.path) && !NOT_PRODUCT_CODE.test(file.path))
      .sort((a, b) => b.lines.added + b.lines.removed - a.lines.added - a.lines.removed);
    if (files.length === 0) continue;
    const [committedAt, subject, message] = git(root, ["log", "-1", `--format=%cI${FIELD}%s${FIELD}%B`, tip]).split(FIELD);
    const patches = Object.fromEntries(files.map((file) => [file.path, git(root, ["diff", "--no-ext-diff", "--no-textconv", base, tip, "--", file.path])]));
    // The served folder lies in this repository (`site-data serve`).
    return { patches, read: { kind: "found", work: { sourceRoot: "/repository", head: tip, base, tip, branch: isAhead ? checkedOut(root) : DEFAULT_BRANCH, commitsAhead: isAhead ? Number(git(root, ["rev-list", "--count", "--no-merges", `${left}..${tip}`])) : null, subject, message, committedAt: new Date(committedAt).toISOString(), files, filesLeftOut: 0, passedOver } } };
  }
  return { patches: {}, read: { kind: "no-code", passedOver: works.length } };
}

/** Wraps the faked runtime's bridge: the walk, the causes, the last work and the recheck's Git state answer from `history`. */
function answerFromHistory(history) {
  const internals = window.__TAURI_INTERNALS__;
  const fallback = internals.invoke.bind(internals);
  const settled = new Map();
  /** The served folder writes no file, so the page is told of the document as the app's watcher tells it. */
  const write = (path, content) => window.__fakeOpenFolder.saved({ [path]: { mtimeMs: Date.now(), content } }, true);
  internals.invoke = async (command, args = {}) => {
    switch (command) {
      case "open_vault_evidence_states":
      case "open_vault_doc_dates":
        return fallback(command, { ...args, history: history.changes });
      case "git_recheck_causes":
        return (args.commits ?? []).filter((commit) => history.subjects[commit]).map((commit) => ({ commit, ...history.subjects[commit] }));
      case "git_recheck_state": {
        const changes = [];
        const placed = (document) => (history.since[document] ?? []).map(({ change, path }) => ({ change: changes.push(change) - 1, path }));
        return {
          repository: true, repoRoot: "/look", head: history.head, branch: history.branch, remoteDefault: "main",
          hold: history.branch === "main" ? { reason: "branch", detail: "main" } : null,
          ...(args.listed ? { standing: { changes, parts: args.listed.map(({ document, source, path }) => ({ document, source, head: history.head, codeHead: history.head, files: [path], isListed: !settled.has(document), changes: placed(document) })) } } : {}),
        };
      }
      case "cited_code":
        return args.documents.flatMap(({ document }) => {
          const cited = history.cited[document];
          return cited ? [args.withLines ? cited : { ...cited, says: null, places: cited.places.map((place) => ({ ...place, patch: null })) }] : [];
        });
      case "git_recheck_diffs":
        return args.requests.map(({ commit, path }) => {
          const diff = history.diffs[`${commit}:${path}`] ?? null;
          return { commit, path, refused: false, diff, lines: diff === null ? 0 : diff.split("\n").length, cut: false };
        });
      case "git_recheck_commit":
        for (const { path, before, after } of args.documents) {
          await write(path, after);
          settled.set(path, before);
        }
        return { outcome: "committed", commit: "e".repeat(40), written: args.documents.map(({ path }) => path), changedMeanwhile: [], detail: null, hold: null, restored: [], left: [], copy: null, rewritten: [] };
      case "git_recheck_undo": {
        const undone = [...settled.keys()];
        for (const [path, before] of settled) await write(path, before);
        settled.clear();
        return { outcome: "undone", commit: "f".repeat(40), undone, skipped: [], detail: null };
      }
      case "last_work":
        return history.last.read;
      case "git_uncommitted_paths":
        return { changed: args.vaultPaths.filter((file) => history.uncommitted.includes(file)), unchecked: [] };
      case "git_source_briefing_patch":
        return args.path in history.last.patches ? { status: "measured", patch: history.last.patches[args.path], truncated: false } : fallback(command, args);
      case "git_recheck_marks_hold":
        return [];
      default:
        return fallback(command, args);
    }
  };
}

/**
 * The init script answering from `directory`'s repository, or none when the vault's cited code is
 * not in it: a sample kept inside this repository cites a project that is not here.
 */
export function gitHistoryStubScripts(directory, files) {
  const repository = repositoryOf(directory);
  if (!repository) return [];
  const history = readHistory(repository.root, repository.prefix, files);
  const citesThisRepository = Object.values(history.changes.cited).some((change) => change.exists);
  return citesThisRepository ? [{ script: answerFromHistory, arg: { ...history, last: readLastWork(repository.root) } }] : [];
}

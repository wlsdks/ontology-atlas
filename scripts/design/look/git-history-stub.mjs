// For a look at a vault inside a Git repository: answers the app's evidence walk and the commit
// subjects Recheck groups by from that repository's real history, read once in Node, so a look at
// `--vault=docs/ontology` shows the concepts the installed app would list as changed.
import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import path from "node:path";

/** The app's walk reads this many commits that touch the asked paths (`DATING_WINDOW_COMMITS`). */
const WINDOW_COMMITS = 3000;
const RECORD = "\u0001";
const FIELD = "\u001f";

function git(cwd, args) {
  return execFileSync("git", ["-c", "core.quotepath=false", ...args], { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}

/** The repository holding `directory` and the vault's place in it, or `null` outside Git. */
export function repositoryOf(directory) {
  try {
    const root = git(directory, ["rev-parse", "--show-toplevel"]).trim();
    const prefix = path.relative(root, directory).split(path.sep).join("/");
    return { root, prefix: prefix ? `${prefix}/` : "" };
  } catch {
    return null;
  }
}

/** `path:` values of every vault document, as written. */
function citedPaths(files) {
  const cited = new Set();
  for (const text of Object.values(files)) {
    const head = text.replace(/\r\n?/g, "\n").match(/^---\n([\s\S]*?)\n---/);
    const value = head?.[1].match(/^path:[ \t]*["']?([^"'\n]+?)["']?[ \t]*$/m)?.[1];
    if (value) cited.add(value);
  }
  return [...cited];
}

/** The newest commit in the window that touched each path, a folder by any file below it. O(commits × files × folders). */
export function readHistory(root, prefix, files) {
  const documents = Object.keys(files).map((relative) => ({ key: relative, repoPath: `${prefix}${relative}`, document: true }));
  const cited = citedPaths(files).map((repoPath) => ({ key: repoPath, repoPath: repoPath.replace(/\/$/, ""), document: false }));
  const wanted = [...documents, ...cited].map((entry) => {
    const onDisk = path.join(root, entry.repoPath);
    const exists = existsSync(onDisk);
    return { ...entry, exists, isDir: exists && statSync(onDisk).isDirectory() };
  });
  const exact = new Map(wanted.filter((entry) => !entry.isDir).map((entry) => [entry.repoPath, entry]));
  const folders = wanted.filter((entry) => entry.isDir);
  const dated = new Map();
  const subjects = {};
  const log = git(root, ["log", `--max-count=${WINDOW_COMMITS}`, `--format=${RECORD}%H${FIELD}%cI${FIELD}%s`, "--name-only", "--", ...wanted.map((entry) => entry.repoPath)]);
  for (const record of log.split(RECORD).slice(1)) {
    const [header, ...names] = record.split("\n");
    const [commit, committedAt, subject] = header.split(FIELD);
    subjects[commit] = { subject, committedAt };
    for (const name of names) {
      if (!name) continue;
      const entry = exact.get(name);
      if (entry && !dated.has(entry)) dated.set(entry, { commit, committedAt });
      for (const folder of folders) if (!dated.has(folder) && name.startsWith(`${folder.repoPath}/`)) dated.set(folder, { commit, committedAt });
    }
  }
  const rows = {};
  for (const entry of wanted) {
    const date = dated.get(entry);
    const key = `${entry.document ? "doc" : "src"}:${entry.key}`;
    rows[key] = { exists: entry.exists, isDir: entry.isDir, lastChangedAt: date?.committedAt ?? null, lastCommit: date?.commit ?? null };
  }
  return { rows, subjects, head: git(root, ["rev-parse", "HEAD"]).trim() };
}

/** Wraps the faked runtime's bridge: the walk, the causes and the recheck's Git state answer from `history`. */
function answerFromHistory(history) {
  const internals = window.__TAURI_INTERNALS__;
  const fallback = internals.invoke.bind(internals);
  const none = { exists: false, isDir: false, lastChangedAt: null, lastCommit: null };
  const row = (key, document) => ({ path: key, ...(history.rows[`${document ? "doc" : "src"}:${key}`] ?? none), document, stamp: document ? null : "look" });
  internals.invoke = async (command, args = {}) => {
    switch (command) {
      case "git_dates_since":
        return { history: "look", reset: false, rows: [...(args.vaultPaths ?? []).map((key) => row(key, true)), ...(args.repoPaths ?? []).map((key) => row(key, false))] };
      case "git_paths_last_change":
        return [...(args.repoPaths ?? []).map((key) => row(key, false)), ...(args.vaultPaths ?? []).map((key) => row(key, true))];
      case "git_evidence_text_pairs":
        return [];
      case "git_recheck_causes":
        return (args.commits ?? []).filter((commit) => history.subjects[commit]).map((commit) => ({ commit, ...history.subjects[commit] }));
      case "git_recheck_state":
        return { repository: true, repoRoot: "/look", head: history.head, branch: "look", remoteDefault: "main", hold: null };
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
  const citesThisRepository = Object.entries(history.rows).some(([key, row]) => key.startsWith("src:") && row.exists);
  return citesThisRepository ? [{ script: answerFromHistory, arg: history }] : [];
}

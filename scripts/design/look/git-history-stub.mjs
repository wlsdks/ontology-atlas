// For a look at a vault inside a Git repository: answers the app's evidence walk and the commit
// subjects Recheck groups by from that repository's real history, read once in Node, so a look at
// `--vault=docs/ontology` shows the concepts the installed app would list as changed.
import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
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
  return { changes, since, subjects, head: git(root, ["rev-parse", "HEAD"]).trim() };
}

/** Wraps the faked runtime's bridge: the walk, the causes and the recheck's Git state answer from `history`. */
function answerFromHistory(history) {
  const internals = window.__TAURI_INTERNALS__;
  const fallback = internals.invoke.bind(internals);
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
          repository: true, repoRoot: "/look", head: history.head, branch: "look", remoteDefault: "main", hold: null,
          ...(args.listed ? { standing: { changes, parts: args.listed.map(({ document, source, path }) => ({ document, source, head: history.head, codeHead: history.head, files: [path], isListed: true, changes: placed(document) })) } } : {}),
        };
      }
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
  return citesThisRepository ? [{ script: answerFromHistory, arg: history }] : [];
}

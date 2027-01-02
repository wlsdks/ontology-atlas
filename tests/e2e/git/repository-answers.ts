import { readFileSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import type { DrawnTree, ListedRefs, PastDefault, RefFork } from "@/shared/contract/git-history";
import type { GitChangedRow, GitFileLines, GitRepositoryChanges } from "@/shared/lib/git/repository/changes";
import type { GitPastCommit, GitRepositoryCommit } from "@/shared/lib/git/repository/history";

import { refsWith } from "../../helpers/repository-refs";
import { fakeOperations } from "../fake-operations";

/**
 * Git's answers for the files, the commits and the names of a repository, laid over the bridge of `git-bridge.ts`. Every shape is one
 * Rust recorded in `tests/fixtures/git-screen/`; a spec only gives a recorded row another path.
 */

type Recorded = { state?: string; args: Record<string, unknown>; answer: unknown };

function recorded(command: string): Recorded[] {
  return JSON.parse(readFileSync(path.join(process.cwd(), "tests/fixtures/git-screen", `${command}.json`), "utf8")) as Recorded[];
}

/** The recorded answer of `git_repository_changes` for one state of a repository. */
export function recordedChanges(state: string): GitRepositoryChanges {
  const found = recorded("git_repository_changes").find((each) => each.state === state);
  if (!found?.answer) throw new Error(`no recorded changes for "${state}"`);
  return structuredClone(found.answer) as GitRepositoryChanges;
}

const rowsByPath = new Map(
  recorded("git_repository_changes").flatMap((each) =>
    ((each.answer as GitRepositoryChanges | null)?.rows ?? []).map((row) => [row.path, row] as const),
  ),
);

/** A recorded row under another path. */
export function rowLike(recordedPath: string, at: string, more: Partial<GitChangedRow> = {}): GitChangedRow {
  const row = rowsByPath.get(recordedPath);
  if (!row) throw new Error(`no recorded row for "${recordedPath}"`);
  return { ...structuredClone(row), path: at, stamp: `stamp of ${at}`, ...more };
}

/** The answer of a repository with these rows. */
export function changesWith(rows: GitChangedRow[], more: Partial<GitRepositoryChanges> = {}): GitRepositoryChanges {
  return { ...recordedChanges("every kind"), rows, total: rows.length, ...more };
}

/** `count` plain changed files, 25 a folder. */
export function manyRows(count: number): GitChangedRow[] {
  return Array.from({ length: count }, (_, i) => {
    const folder = String(Math.floor(i / 25)).padStart(4, "0");
    return rowLike("src/app.ts", `src/part-${folder}/file-${String(i).padStart(5, "0")}.ts`);
  });
}

const linesByPath = new Map(
  recorded("git_file_lines").flatMap((each) => ((each.answer as GitFileLines[] | null) ?? []).map((lines) => [lines.path, lines] as const)),
);

/** The recorded lines of one file, under another path. */
export function linesLike(recordedPath: string, at: string, more: Partial<GitFileLines> = {}): GitFileLines {
  const lines = linesByPath.get(recordedPath);
  if (!lines) throw new Error(`no recorded lines for "${recordedPath}"`);
  return { ...structuredClone(lines), path: at, stamp: `stamp of ${at}`, ...more };
}

/** For a file with no lines of its own, those of a recorded file that changed the same way: a deleted one has only removed lines. */
const LINES_OF_CHANGE = {
  added: linesLike("src/new.ts", ""),
  deleted: linesLike("src/gone.ts", ""),
  modified: linesLike("src/app.ts", ""),
  conflict: linesLike("src/app.ts", ""),
  renamed: linesLike("map/new-name.md", ""),
};

/** A recorded commit under another hash, with the files given. */
export function commitLike(hash: string, more: Partial<GitRepositoryCommit> = {}): GitRepositoryCommit {
  const found = recorded("git_repository_commit").map((each) => each.answer as GitRepositoryCommit | null).find((each) => each?.body);
  if (!found) throw new Error("no recorded commit with a body");
  return { ...structuredClone(found), hash, ...more };
}

export interface RepositoryAnswers {
  /** What the repository names; `main` alone when absent. */
  refs?: ListedRefs;
  /** The commits of another branch, tag or worktree, by the commit it stands on. */
  histories?: Record<string, GitPastCommit[]>;
  /** Commits that the default branch does not hold, by branch; no default branch when absent. */
  past?: PastDefault;
  /** The commit of the default branch that has the changes of a tip, by the hash of that tip. */
  landed?: Readonly<Record<string, string>>;
  /** Where the commits from one left the default branch, by its hash. */
  forks?: Record<string, RefFork>;
  /** The branch tree, asked each time; without one it cannot be read, and the plain list stands in. */
  tree?: () => DrawnTree;
  /** What each of its lines holds, by its newest commit: all the rows of a twig, or those below the shown ones of the checked-out branch. */
  treeLines?: Record<string, GitPastCommit[]>;
  /** How long the two reads above take. */
  pastMs?: number;
  /** One answer a read, the last one repeated; an error's words make the read fail. */
  changes: (GitRepositoryChanges | string)[];
  /** How long the list takes to read. The count alone is quicker, as in Git. */
  readMs?: number;
  /** What came onto the branch, newest first; the bridge pages and searches it as Rust does. */
  commits?: GitPastCommit[];
  /** What each merge brought, by its hash; a search finds these commits too. */
  merged?: Record<string, GitPastCommit[]>;
  ownName?: string | null;
  /** Lines by path; every other file answers those recorded for it, or for one that changed the same way. */
  lines?: GitFileLines[];
  /** Opened commits; every other one answers a recorded commit. */
  opened?: GitRepositoryCommit[];
}

/** Call after `installGitBridge`. */
export async function answerRepository(page: Page, answers: RepositoryAnswers): Promise<void> {
  const history = answers.commits ?? (recorded("git_repository_history")[1]!.answer as { commits: GitPastCommit[] }).commits;
  const opened = answers.opened ?? [];
  await page.addInitScript(
    ({ changes, readMs, commits, histories, merged, ofTree, ownName, lines, opened, recordedLines, linesOfChange, plainCommit }) => {
      const held = window as unknown as {
        __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
        __repository: { changes: unknown[]; commits: typeof commits; lines: typeof lines; calls: { command: string; args: unknown }[] };
      };
      const internals = held.__TAURI_INTERNALS__;
      const fallback = internals.invoke.bind(internals);
      const repository = { changes, commits, lines, calls: [] as { command: string; args: unknown }[] };
      held.__repository = repository;
      const nowChanges = () => repository.changes[0] as { rows: unknown[]; total: number } | string;
      internals.invoke = async (command, args = {}) => {
        if (!/^git_(repository|identity|changed_file_count|file_lines|open_in_editor)/.test(command)) return fallback(command, args);
        repository.calls.push({ command, args });
        switch (command) {
          case "git_repository_changes": {
            const answer = nowChanges();
            if (repository.changes.length > 1) repository.changes.shift();
            if (readMs > 0) await new Promise((resolve) => setTimeout(resolve, readMs));
            if (typeof answer === "string") throw answer;
            return structuredClone(answer);
          }
          case "git_changed_file_count": {
            const answer = nowChanges();
            return typeof answer === "string" ? null : answer.total;
          }
          case "git_repository_history": {
            const commits = histories[String(args.from)] ?? repository.commits;
            const query = typeof args.query === "string" ? args.query.toLowerCase() : null;
            const found = query
              ? commits.flatMap((each) => [each, ...(merged[each.hash] ?? []).map((one) => ({ ...one, broughtBy: { hash: each.hash, subject: each.subject, brought: each.brought ?? 0 } }))]).filter((each) => `${each.subject}\n${each.pullRequestTitle ?? ""}\n${each.author}\n${each.hash}`.toLowerCase().includes(query))
              : commits;
            const skip = Number(args.skip);
            return { from: commits[0]?.hash ?? "", commits: found.slice(skip, skip + 200), more: found.length > skip + 200 };
          }
          case "git_file_lines": {
            const asked = (args.files as { path: string }[]).map((file) => file.path);
            const opens = args.open as string[];
            type Listed = { path: string; stamp?: string; change: keyof typeof linesOfChange; added: number | null; removed: number | null };
            const listed: Listed[] = args.commit === null
              ? ((nowChanges() as { rows?: Listed[] }).rows ?? [])
              : (opened.find((each) => each.hash === args.commit) ?? plainCommit).paths;
            /** No more lines than the file's own counts; a renamed file has some only when it was edited too. */
            const linesLikeIt = (row: Listed | undefined) => {
              const count = (row?.added ?? 0) + (row?.removed ?? 0);
              const like = linesOfChange[row?.change === "renamed" && count > 0 ? "added" : (row?.change ?? "modified")];
              if (like.content.form !== "lines" || like.content.lines.some((line) => line.kind === "same")) return like;
              const changed = like.content.lines.slice(0, count);
              return { ...like, changed: changed.length, shown: changed.length, content: { form: "lines" as const, lines: changed } };
            };
            return asked.map((path) => {
              const own = repository.lines.filter((each) => each.path === path);
              const row = listed.find((each) => each.path === path);
              // As Rust answers for a file that is not changed, or no longer.
              if (!row && args.commit === null) return { path, stamp: null, changed: null, shown: 0, content: { form: "none", why: "unreadable" } };
              const answer = own.find((each) => (each.content.form === "lines") === opens.includes(path))
                ?? own[0]
                ?? recordedLines.find((each) => each.path === path)
                ?? { ...linesLikeIt(row), path };
              return { ...answer, stamp: row?.stamp ?? null };
            });
          }
          case "git_repository_commit": {
            const own = opened.find((each) => each.hash === args.commit);
            const past = [...repository.commits, ...Object.values(merged).flat(), ...Object.values(histories).flat(), ...ofTree].find((each) => each.hash === args.commit);
            return own ?? (past ? { ...plainCommit, ...past } : null);
          }
          case "git_open_in_editor":
            return null;
          case "git_identity":
            return { name: ownName, email: "me@x.example", source: "person", sourceName: null, draw: false, setTwice: false, mayBeUnsigned: false, settingsElsewhere: null };
          default:
            return fallback(command, args);
        }
      };
    },
    { changes: answers.changes, readMs: answers.readMs ?? 0, commits: history, histories: answers.histories ?? {}, merged: answers.merged ?? {}, ofTree: [...Object.values(answers.tree?.().commits ?? {}), ...Object.values(answers.treeLines ?? {}).flat()], ownName: answers.ownName ?? history[0]?.author ?? null,
      lines: answers.lines ?? [], opened, recordedLines: [...linesByPath.values()], linesOfChange: LINES_OF_CHANGE, plainCommit: commitLike("") },
  );
  const refs = answers.refs ?? refsWith();
  const later = async <T,>(answer: T): Promise<T> => {
    if (answers.pastMs) await new Promise((resolve) => setTimeout(resolve, answers.pastMs));
    return answer;
  };
  await fakeOperations(page, {
    repository_refs: () => ({ kind: "read", refs }),
    set_aside_found: () => ({ back: [], beside: [], kept: [], stashes: [] }),
    commits_past_default: () => later({ kind: "read", past: answers.past ?? null }),
    branches_landed: ({ tips }) => later({ kind: "read", landed: { base: refs.branches.find(({ name }) => name === answers.past?.defaultBranch)?.hash ?? "", tips: tips.map((tip) => ({ tip, landedAs: answers.landed?.[tip] ?? null })) } }),
    fork_of_ref: ({ hash }) => later({ kind: "read", fork: answers.forks?.[hash] ?? null }),
    branch_tree: () => (answers.tree ? { kind: "read", tree: answers.tree() } : { kind: "unread", why: "unreadable" }),
    branch_line: ({ hash, skip, take }) => {
      const tree = answers.tree?.();
      const line = answers.treeLines?.[hash];
      const isMine = tree?.mine?.hash === hash;
      if (!tree || !line || !(isMine || tree.places.some(({ twigs, folded }) => [...twigs, ...folded].some((twig) => twig.hash === hash)))) return { kind: "moved" };
      const from = skip - (isMine ? tree.mine!.rows.length : 0);
      const left = Math.max(0, line.length - from - take);
      return { kind: "read", commits: line.slice(from, from + take), below: { rows: left, commits: left } };
    },
    merged_commits: ({ merge, skip }) => {
      const brought = answers.merged?.[merge] ?? [];
      return { kind: "read", commits: brought.slice(skip, skip + 200), more: brought.length > skip + 200 };
    },
  });
}

/** What Git answers from the next read on. */
export function nowAnswers(page: Page, changes: GitRepositoryChanges): Promise<void> {
  return page.evaluate((next) => {
    (window as unknown as { __repository: { changes: unknown[] } }).__repository.changes = [next];
  }, changes);
}

/** Another `HEAD` in a terminal: the files and the past commits as Git answers them from the next read on. */
export function nowStandsOn(page: Page, changes: GitRepositoryChanges, commits: GitPastCommit[]): Promise<void> {
  return page.evaluate((next) => {
    Object.assign((window as unknown as { __repository: object }).__repository, { changes: [next.changes], commits: next.commits });
  }, { changes, commits });
}

/** The window comes to the front, which reads again. */
export function comeToFront(page: Page): Promise<void> {
  return page.evaluate(() => void window.dispatchEvent(new Event("focus")));
}

/** The person was in a terminal: the window lost the focus and has it again. */
export function comeBackFromTerminal(page: Page): Promise<void> {
  return page.evaluate(() => ["blur", "focus"].forEach((name) => void window.dispatchEvent(new Event(name))));
}

export function repositoryCalls(page: Page, command: string): Promise<Record<string, unknown>[]> {
  return page.evaluate(
    (wanted) =>
      (window as unknown as { __repository: { calls: { command: string; args: Record<string, unknown> }[] } }).__repository.calls
        .filter((call) => call.command === wanted)
        .map((call) => call.args),
    command,
  );
}

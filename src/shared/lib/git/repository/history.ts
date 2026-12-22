import { nativeInvoke } from "@/shared/lib/desktop-shell/native-invoke";

/** Typed wrappers over `src-tauri/src/git/repository_history.rs`, which owns the contract. */

/** Rust `GitPastCommit`. */
export interface GitPastCommit {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  isoTime: string;
  merge: boolean;
}

/** Rust `GitRepositoryHistory`. */
export interface GitRepositoryHistory {
  /** The commit the first page was read from: later pages ask from it, so they stay whole when `HEAD` moves. */
  from: string;
  commits: GitPastCommit[];
  more: boolean;
}

/**
 * The next 200 commits after `skip`, newest first. `query` is looked for in subject, body, author and
 * hash of the whole history. `null` outside a repository.
 */
export async function gitRepositoryHistory(
  vaultPath: string,
  asked: { from: string | null; skip: number; query: string | null },
): Promise<GitRepositoryHistory | null> {
  return (await nativeInvoke()?.<GitRepositoryHistory | null>("git_repository_history", { vaultPath, ...asked })) ?? null;
}

/** The name the next commit here will carry, which says whose commits are the person's own. */
export async function gitCommitAuthorName(vaultPath: string): Promise<string | null> {
  return (await nativeInvoke()?.<{ name: string | null } | null>("git_identity", { vaultPath }))?.name ?? null;
}

/** Rust `GitCommitPath`. */
export interface GitCommitPath {
  path: string;
  oldPath: string | null;
  change: "added" | "modified" | "deleted" | "renamed";
  /** `null` where Git compares no lines, and for a secret name. */
  added: number | null;
  removed: number | null;
  secret: boolean;
}

/** Rust `GitRepositoryCommit`. */
export interface GitRepositoryCommit extends GitPastCommit {
  authorEmail: string;
  body: string;
  bodyCut: boolean;
  coAuthors: string[];
  /** A shallow clone holds the commit but not what it changed. */
  parentNotFetched: boolean;
  paths: GitCommitPath[];
}

/** One commit with every file it changed; `null` where this repository does not hold it. */
export async function gitRepositoryCommit(vaultPath: string, commit: string): Promise<GitRepositoryCommit | null> {
  return (await nativeInvoke()?.<GitRepositoryCommit | null>("git_repository_commit", { vaultPath, commit })) ?? null;
}

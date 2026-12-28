import type { GitPastCommit } from "@/shared/contract/git-history";
import { call } from "@/shared/lib/atlas-client/call";
import { nativeInvoke } from "@/shared/lib/desktop-shell/native-invoke";

export type { GitPastCommit };

/** Typed wrappers over `src-tauri/crates/git-history/src/repository_history.rs`, which owns the contract. */

/** Rust `GitRepositoryHistory`. */
export interface GitRepositoryHistory {
  /** The commit the first page was read from: later pages ask from it, so they stay whole when `HEAD` moves. */
  from: string;
  commits: GitPastCommit[];
  more: boolean;
}

/**
 * The next 200 commits after `skip`, newest first: those made on the branch and the merges into it. A
 * `query` is looked for in subject, body, author and hash of the whole history, what a merge brought
 * included. `null` outside a repository.
 */
export async function gitRepositoryHistory(
  vaultPath: string,
  asked: { from: string | null; skip: number; query: string | null },
): Promise<GitRepositoryHistory | null> {
  return (await nativeInvoke()?.<GitRepositoryHistory | null>("git_repository_history", { vaultPath, ...asked })) ?? null;
}

/** The next 200 commits that `merge` brought onto the branch, newest first. */
export async function mergedCommits(vaultPath: string, merge: string, skip: number): Promise<{ commits: GitPastCommit[]; more: boolean }> {
  const reply = await call("merged_commits", { vaultPath, merge, skip });
  if (reply.kind === "failed") throw new Error(reply.failure.code);
  if (reply.value.kind === "unread") throw new Error(reply.value.why);
  return reply.value;
}

/** How many files each of at most 200 `commits` changed, by its hash. */
export async function changedFileCounts(vaultPath: string, commits: string[]): Promise<Record<string, number | undefined>> {
  const reply = await call("changed_file_counts", { vaultPath, commits });
  if (reply.kind === "failed") throw new Error(reply.failure.code);
  if (reply.value.kind === "unread") throw new Error(reply.value.why);
  return reply.value.files;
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

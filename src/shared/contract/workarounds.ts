// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p workarounds --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** The task of a fix Atlas started, for a new conversation that goes on with it. */
    fix_task_again: { kind: 'fetch'; input: FixTaskAgainInput; output: string | null; code: never };
  }
  interface Acts {
    /** Deletes the worktree of a fix Atlas started, and then its branch. */
    fix_worktree_delete: { kind: 'act'; input: FixWorktreeDeleteInput; shown: FixWorktreeLoss; did: FixWorktreeDeleted; code: 'fix-agent-still-running' | 'fix-branch-in-use' | 'fix-changed-since' | 'fix-head-elsewhere' | 'fix-holds-repository' | 'fix-new-files-kept' | 'fix-operation-open' | 'fix-still-changing' | 'fix-unknown' | 'fix-unreadable' | 'fix-worktree-in-use' | 'fix-worktree-locked' | 'fix-worktree-partly-deleted' };
  }
}

export type FixCommit = { sha: string, subject: string, };

export type FixStands = "whole" | "half-deleted" | "half-started" | "left-over" | "branch-only";

export type FixTaskAgainInput = { vaultPath: string,
/**
 * `atlas/fix-…`, as the list of fixes names it.
 */
branch: string, };

export type FixWorktreeDeleteInput = {
/**
 * `atlas/fix-…`, as the list of fixes names it.
 */
branch: string, };

export type FixWorktreeDeleted = "whole" | "branch-kept";

/**
 * What stands nowhere else and goes with the worktree and its branch.
 */
export type FixWorktreeLoss = { stands: FixStands,
/**
 * Where it is, or was.
 */
worktree: string,
/**
 * Newest first: those no other branch, tag or remote branch holds.
 */
commits: Array<FixCommit>, moreCommits: number,
/**
 * How many commits are on no branch any more, and were once checked out here.
 */
unnamedCommits: number, uncommitted: LostPaths,
/**
 * What Atlas never commits from a fix, as an agent's own settings.
 */
leftOut: LostPaths,
/**
 * What the repository tells Git to ignore; a folder ends in `/`.
 */
ignored: LostPaths,
/**
 * What the check of the fix changed in a worktree of its own.
 */
checked: LostPaths,
/**
 * How many files are gone from the worktree already, and stand in Git.
 */
deleted: number, };

export type LostPaths = { paths: Array<string>,
/**
 * How many are not named here.
 */
more: number, };

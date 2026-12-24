// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

export interface WorkaroundsActs {
  /** Deletes the worktree of a fix Atlas started, and then its branch. */
  fix_worktree_delete: { kind: 'act'; input: FixWorktreeDeleteInput; shown: FixWorktreeLoss; did: FixWorktreeDeleted; code: 'fix-agent-still-running' | 'fix-branch-in-use' | 'fix-changed-since' | 'fix-head-elsewhere' | 'fix-holds-repository' | 'fix-operation-open' | 'fix-still-changing' | 'fix-unknown' | 'fix-unreadable' | 'fix-worktree-gone' | 'fix-worktree-partly-deleted' };
}

export type FixCommit = { sha: string, subject: string, };

export type FixWorktreeDeleteInput = {
/**
 * `atlas/fix-…`, as the list of fixes names it.
 */
branch: string, };

export type FixWorktreeDeleted = "whole" | "branch-kept";

/**
 * What stands nowhere else and goes with the worktree and its branch.
 */
export type FixWorktreeLoss = { worktree: string,
/**
 * Newest first: those no other branch, tag or remote branch holds.
 */
commits: Array<FixCommit>, moreCommits: number, uncommitted: LostPaths,
/**
 * What Atlas never commits from a fix, as an agent's own settings.
 */
leftOut: LostPaths,
/**
 * What the repository tells Git to ignore; a folder ends in `/`.
 */
ignored: LostPaths, };

export type LostPaths = { paths: Array<string>,
/**
 * How many are not named here.
 */
more: number, };

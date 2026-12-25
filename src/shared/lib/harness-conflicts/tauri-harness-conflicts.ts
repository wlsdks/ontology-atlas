import { invoke, isTauri } from '@tauri-apps/api/core';

import type { AgentTool } from '@/shared/lib/work-status/tauri-work-status';

/**
 * The installed app's Harness Conflicts (`src-tauri/crates/work-screen/src/harness_conflicts.rs`): every type mirrors a
 * Rust payload field for field. The web has none: `readHarnessConflicts` answers null there.
 */

/** One branch of a pair. `path` is null for the base branch, which no session works on here. */
export interface ConflictSide {
  /** The branch, or the worktree's folder and short commit when it is detached. */
  branch: string;
  path: string | null;
  /** Short hash of the compared commit. */
  head: string;
  committedAtMs: number;
  agent: AgentTool | null;
  /** A merge, rebase, cherry-pick or revert is under way there. */
  inProgress: boolean;
  /** Of this pair's shared files, how many hold changes not committed on this side. */
  uncommittedFiles: number;
}

export interface ConflictCommit {
  hash: string;
  subject: string;
}

/**
 * One place both sides changed. Each text is cut at the read's line limit; `more*` counts the rest.
 * `before` is empty too when several merge bases that collide leave no one text before both.
 */
export interface ConflictHunk {
  lineA: number;
  lineB: number;
  a: string[];
  b: string[];
  before: string[];
  moreA: number;
  moreB: number;
  moreBefore: number;
}

/**
 * `hidden`: a name the file has or had looks like it holds secrets, so no text was read.
 * `ownProgram`: a Git config names a program to merge it, which Atlas does not run. `tooLarge`: a text is
 * past the size one read takes in. Only `text` has hunks.
 */
export type ConflictFileKind = 'text' | 'deletedByA' | 'deletedByB' | 'binary' | 'otherName' | 'ownProgram' | 'tooLarge' | 'hidden';

export interface ConflictFile {
  path: string;
  kind: ConflictFileKind;
  hunks: ConflictHunk[];
  /** Places past the read's limit, by line number on each side. */
  morePlaces: { lineA: number; lineB: number }[];
  /** Up to three commits a side, newest first, that changed this file since the merge base. */
  commitsA: ConflictCommit[];
  commitsB: ConflictCommit[];
}

export interface ConflictPair {
  /** Stable while both branches keep their names. */
  id: string;
  a: ConflictSide;
  /** The base branch is always side B. */
  b: ConflictSide;
  bIsBase: boolean;
  /** Branches with no agent at work and no commit for seven days; such a pair is out of the count. */
  quiet: string[];
  files: ConflictFile[];
}

export interface CleanPair {
  id: string;
  a: string;
  b: string;
  files: string[];
}

export interface UntriedPair extends CleanPair {
  /** `uncommitted`: the shared change is not committed yet, on `branch`. */
  reason: 'uncommitted' | 'limit' | 'failed';
  branch: string | null;
}

/**
 * A branch the read holds a result for, the base branch aside, with the worktree it is open in.
 * Workshop's snapshot gives the folder, agent and count; a branch it has no row for keeps its name.
 */
export interface ComparedBranch {
  branch: string;
  path: string | null;
  agent: AgentTool | null;
  /** Commits past the base branch. */
  ahead: number | null;
}

export type HarnessConflictsRead =
  | { state: 'oneWorktree' }
  | { state: 'oldGit'; version: string }
  | { state: 'noBase'; repository: string }
  | { state: 'failed'; repository: string }
  | {
      state: 'read';
      readAtMs: number;
      base: string;
      /** Branches compared, the base branch aside. */
      branches: number;
      /**
       * Branches with a pair this read holds a result for, the base branch aside. One whose pairs
       * are all in `untried` is not here, and neither is one no worktree has any more.
       */
      compared: ComparedBranch[];
      /** Listed order: live pairs first, by number of files then newest commit; quiet ones last. */
      pairs: ConflictPair[];
      clean: CleanPair[];
      untried: UntriedPair[];
    };

/** Pairs the tab's number and Workshop count. */
export function countLivePairs(read: HarnessConflictsRead | null): number {
  return read?.state === 'read' ? read.pairs.filter((pair) => pair.quiet.length === 0).length : 0;
}

/**
 * Compare the branches open in the repository's worktrees. Rust keeps the last answer per pair of
 * commits, so a read after no commit moved starts no trial merge; `again` also retries the pairs Git
 * gave no verdict on.
 */
export async function readHarnessConflicts(repositoryPath: string, again = false): Promise<HarnessConflictsRead | null> {
  if (!isTauri()) return null;
  return invoke<HarnessConflictsRead>('harness_conflicts_read', { repositoryPath, again });
}

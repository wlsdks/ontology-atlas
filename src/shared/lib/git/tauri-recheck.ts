import { invoke as tauriInvoke, isTauri } from '@tauri-apps/api/core';

import { inTurn } from './repository/turn-wait';

/** The desktop commands of a scheduled recheck (`src-tauri/crates/document-recheck/src/recheck.rs`); each is `null` without the bridge. */

function invoke<T>(command: string, args: Record<string, unknown>): Promise<T> | null {
  if (typeof window === 'undefined' || !isTauri()) return null;
  return tauriInvoke<T>(command, args);
}

export interface RecheckGitState {
  repository: boolean;
  /** The repository's top folder. */
  repoRoot: string | null;
  head: string | null;
  branch: string | null;
  remoteDefault: string | null;
  /** Why Git cannot commit a mark here: `aside` when the branch kept for marks cannot take one, `detail` naming why. */
  hold: { reason: 'git' | 'branch' | 'aside'; detail: string } | null;
  /** The branch marks go to while the default branch is checked out, by its documents. */
  aside?: {
    branch: string;
    /** With an answer that is not merged yet. */
    answered: string[];
    /** Those of `answered` whose words it changed: their files have them once it is merged. */
    reworded: string[];
    /** Whose corrected words it has no longer, as the default branch changed the same ones or has no such document. */
    dropped: string[];
  } | null;
  /** The same of that branch while another one than the default is checked out: marks go to the open one, and these still wait. */
  waiting?: NonNullable<RecheckGitState['aside']>;
  /** How the rows asked about stand; absent when none were asked about or Git could not say. */
  standing?: { parts: ListedPart[]; changes?: ChangeSince[] };
}

export type GitHold = NonNullable<RecheckGitState['hold']>;

/** A row of Recheck's list as the page shows it (`src-tauri/crates/document-recheck/src/recheck/listed.rs`). */
export interface ListedRow {
  document: string;
  /** The connected code folder its files are in; `null` for the repository around the folder. */
  source: string | null;
  path: string;
  commit: string | null;
}

/** What a mark on a part certifies: the commits its map and code stood at, and the paths it cites. */
export interface SeenPart {
  document: string;
  source: string | null;
  head: string;
  codeHead: string;
  files: string[];
  /** The names commits gave them since. */
  movedTo: string[];
}

export interface ListedPart extends SeenPart {
  /** `false` when Git already says something newer of the part than its row does. */
  isListed: boolean;
  /**
   * Every commit that touched a file the part cites since its document was last checked, newest
   * first: its place in `changes` of the answer and the first cited file it touched. Absent or null
   * when Git could not say.
   */
  changes?: { change: number; path: string }[] | null;
}

/** What one commit says of itself; `breaking` and `reverts` are read from its whole message. */
export interface ChangeSince {
  commit: string;
  committedAt: string;
  subject: string;
  breaking: boolean;
  reverts: boolean;
}

export interface RecheckDiff {
  commit: string;
  path: string;
  refused: boolean;
  diff: string | null;
  lines: number;
  cut: boolean;
}

export interface RecheckDocumentWrite {
  path: string;
  before: string;
  after: string;
}

export interface RecheckCommitResult {
  outcome: 'committed' | 'nothing' | 'held' | 'head-moved' | 'refused';
  commit: string | null;
  /** The branch the commit went to, when it is not the checked-out one. */
  aside?: string | null;
  written: string[];
  changedMeanwhile: string[];
  /** Documents with other words waiting on the branch beside the default one, left as they are until it is merged. */
  awaitsMerge?: string[];
  detail: string | null;
  /** When `held`: why Git could not commit when the run finished. */
  hold: RecheckGitState['hold'];
  restored: string[];
  left: string[];
  copy: string | null;
  /** After a commit: documents that are no longer what Atlas wrote, saved over while it committed. */
  rewritten: string[];
  /** Documents left as they are because their code is no longer what `seen` holds. */
  codeMoved?: string[];
  /** Documents left as they are because they were listed at a commit this branch does not hold. */
  offBranch?: string[];
  /** Of `rewritten`, those whose text on disk is not the committed one, so no undo takes them back. */
  diskDiffers?: string[];
}

export interface RecheckUndoResult {
  outcome: 'undone' | 'nothing' | 'gone' | 'held' | 'refused';
  commit: string | null;
  aside?: string | null;
  undone: string[];
  skipped: string[];
  detail: string | null;
  /** When `held`: why Git cannot commit here now. */
  hold: RecheckGitState['hold'];
}

/** `listed` also asks how those rows stand, all at the one `head` of the answer. */
export async function gitRecheckState(vaultPath: string, listed?: readonly ListedRow[]): Promise<RecheckGitState | null> {
  return (await invoke<RecheckGitState>('git_recheck_state', { vaultPath, ...(listed ? { listed: [...listed] } : {}) })) ?? null;
}

/** `earlierNames` are the ones the file had before commits moved it to `path`. */
export async function gitRecheckDiffs(
  vaultPath: string,
  requests: readonly { commit: string; path: string; earlierNames: readonly string[]; source: string | null }[],
  maxLines: number,
): Promise<RecheckDiff[] | null> {
  return (await invoke<RecheckDiff[]>('git_recheck_diffs', { vaultPath, requests: [...requests], maxLines })) ?? null;
}

/**
 * `codePaths` are looked for in `source`, a connected code folder, or with `null` in the repository
 * around the folder. `unchecked`: paths past Git's request cap or in a code folder that cannot be
 * read, which were not asked about.
 */
export async function gitUncommittedPaths(
  vaultPath: string,
  vaultPaths: readonly string[],
  codePaths: readonly string[],
  source: string | null,
): Promise<{ changed: string[]; unchecked: string[] } | null> {
  return (await invoke<{ changed: string[]; unchecked: string[] }>('git_uncommitted_paths', { vaultPath, vaultPaths: [...vaultPaths], codePaths: [...codePaths], source })) ?? null;
}

/** The documents whose `evidence_checked` mark still stands; see `git_recheck_marks_hold`. */
export async function gitRecheckMarksHold(vaultPath: string, marks: readonly { path: string; mark: string }[]): Promise<string[] | null> {
  return (await invoke<string[]>('git_recheck_marks_hold', { vaultPath, marks: [...marks] })) ?? null;
}

export async function gitRecheckCommit(input: {
  vaultPath: string;
  roundId: string;
  passId: string;
  expectedHead: string;
  message: string;
  documents: readonly RecheckDocumentWrite[];
  /** What a person saw of each document; one that is not here, or is so no longer, is left as it is. */
  seen?: readonly SeenPart[];
}): Promise<RecheckCommitResult | null> {
  return (await inTurn(input.vaultPath, 'recheck', async () => invoke<RecheckCommitResult>('git_recheck_commit', { ...input, documents: [...input.documents] }))) ?? null;
}

export interface RecheckRecovered {
  roundId: string;
  passId: string;
  restored: string[];
}

export async function gitRecheckRecover(vaultPath: string): Promise<RecheckRecovered | null> {
  return (await invoke<RecheckRecovered | null>('git_recheck_recover', { vaultPath })) ?? null;
}

export async function gitRecheckUndo(input: {
  vaultPath: string;
  runCommit: string;
  paths: readonly string[];
  message: string;
}): Promise<RecheckUndoResult | null> {
  return (await inTurn(input.vaultPath, 'recheck', async () => invoke<RecheckUndoResult>('git_recheck_undo', { ...input, paths: [...input.paths] }))) ?? null;
}

/** The change behind a stale concept: a commit of the repository its code is in, as `git_recheck_causes` reads it. */
export interface RecheckCause {
  commit: string;
  subject: string;
  committedAt: string;
}

/** Subject and time of each named commit; an unknown one is left out. */
export async function gitRecheckCauses(vaultPath: string, commits: readonly string[]): Promise<RecheckCause[] | null> {
  return (await invoke<RecheckCause[]>('git_recheck_causes', { vaultPath, commits: [...commits] })) ?? null;
}

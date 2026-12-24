import { invoke as tauriInvoke, isTauri } from '@tauri-apps/api/core';

/** The desktop commands of a scheduled recheck (`src-tauri/src/git/recheck.rs`); each is `null` without the bridge. */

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
  hold: { reason: 'git' | 'branch'; detail: string } | null;
  /** How the rows asked about stand; absent when none were asked about or Git could not say. */
  standing?: { parts: ListedPart[]; changes?: ChangeSince[] };
}

/** A row of Recheck's list as the page shows it (`src-tauri/src/git/recheck/listed.rs`). */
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

/** The lines one document gives as its evidence (`src-tauri/src/git/recheck/cited.rs`). */
export interface CitedCode {
  /** Vault-relative. */
  document: string;
  /** What the document says above its first heading; only with the lines. */
  says: string | null;
  /** When the document last changed. */
  comparedAt: string | null;
  /** Empty for a document that cites no line. */
  places: CitedPlace[];
}

export interface CitedPlace {
  /** Its name and lines when the document last changed. */
  path: string;
  start: number;
  end: number;
  /** `null` for a file that is gone. */
  pathNow: string | null;
  /** Of those lines, how many are no longer there as they were. */
  changed: number;
  /** Lines written between them, in place of none. */
  added: number;
  /** The lines and what stands in their place, as one hunk; `null` when not asked for, unchanged or withheld. */
  patch: string | null;
  refused: boolean;
}

export interface RecheckDocumentWrite {
  path: string;
  before: string;
  after: string;
}

export interface RecheckCommitResult {
  outcome: 'committed' | 'nothing' | 'held' | 'head-moved' | 'refused';
  commit: string | null;
  written: string[];
  changedMeanwhile: string[];
  detail: string | null;
  /** When `held`: why Git could not commit when the run finished. */
  hold: { reason: 'git' | 'branch'; detail: string } | null;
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
  undone: string[];
  skipped: string[];
  detail: string | null;
  /** When `held`: why Git cannot commit here now. */
  hold: { reason: 'git' | 'branch'; detail: string } | null;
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

/** The lines each document cites and how many of them changed; `withLines` also reads the lines. */
export async function gitRecheckCited(
  vaultPath: string,
  documents: readonly { document: string; source: string | null }[],
  withLines: boolean,
): Promise<CitedCode[] | null> {
  return (await invoke<CitedCode[]>('git_recheck_cited', { vaultPath, documents: [...documents], withLines })) ?? null;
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
  return (await invoke<RecheckCommitResult>('git_recheck_commit', { ...input, documents: [...input.documents] })) ?? null;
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
  return (await invoke<RecheckUndoResult>('git_recheck_undo', { ...input, paths: [...input.paths] })) ?? null;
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

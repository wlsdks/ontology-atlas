import { nativeInvoke } from "@/shared/lib/desktop-shell/native-invoke";
import { withinAppWriteWindow } from "@/shared/lib/edit-provenance/app-write-windows";

import type { GitOperation } from "../tauri-git";
import type { GitCommitAnswer, GitShownFile } from "./commit";
import { inTurn } from "./turn-wait";

/**
 * Typed wrappers over `src-tauri/crates/stopped-merge/src/merge_stop.rs`, which owns the contract: what Git was stopped
 * in the middle of, and the acts that settle, finish and abort a merge.
 */

/** What a person can choose for one file. *Keep* and *delete* are for a file that one side deleted. */
export type GitSettleChoice = "ours" | "theirs" | "keep" | "delete";

/** Rust `GitConflict`. */
export interface GitConflict {
  path: string;
  /** Opaque: compared and sent back, never read. */
  stamp: string;
  /** Conflicts between marks that pair up. 0 of an open text file: its marks do not, or it is withheld. */
  places: number;
  shape: "marks" | "pickSide" | "deletedHere" | "deletedThere";
  /** `null` while it is open; only a merge has settled files. */
  settled: "edited" | "ours" | "theirs" | "kept" | "deleted" | null;
  /** Each side's bytes; `null` for a side without the file, and both for a withheld one. */
  sides: { ours: number | null; theirs: number | null };
  /** `gitConflictImage` has its sides as pictures. */
  image: boolean;
}

export interface GitSideCommit {
  hash: string;
  subject: string;
}

/** Whose text each side is. Rust `GitStoppedSides`. */
export interface GitStoppedSides {
  /** `already` counts the commits a rebase has moved onto it. */
  here: { name: string | null; commit: GitSideCommit | null; already: number };
  /** `undone`: a revert, whose side is the text from before that commit. */
  applied: { name: string | null; commit: GitSideCommit | null; undone: boolean };
}

/** Rust `GitStopped`. */
export interface GitStopped {
  operation: GitOperation;
  /** The branch or the commit that is merged or applied. */
  from: string | null;
  files: GitConflict[];
  /** How many files the act changed without a conflict, and their names, 5,000 at most. */
  clean: number;
  cleanPaths: string[];
  /** Every conflict of a merge is settled. */
  ready: boolean;
  /** For a terminal, all acts but a merge: what goes on first, then what ends it. */
  commands: string[];
  abort: "offered" | "gitTooOld" | "severalHeads" | null;
  /** Nothing is being applied; only the list of the commits to come is left. */
  onlyList: boolean;
  heads: number;
  /** `null` for a merge: `from` says it. */
  sides: GitStoppedSides | null;
}

/** A line of one side. A marked piece is a word this side alone has; `alike`: the other has most of its words. */
export interface GitSideLine {
  pieces: { text: string; marked: boolean }[];
  alike: boolean;
}

export interface GitConflictPlace {
  /** Of the start mark, counted from 1. */
  line: number;
  ours: GitSideLine[];
  /** Of the first line of `theirs`. */
  theirsLine: number;
  theirs: GitSideLine[];
  /** Unchanged lines right above the start mark, three at most. */
  before: string[];
  /** Unchanged lines right under the end mark, three at most, none that the next place's `before` has. */
  after: string[];
  afterLine: number;
}

/** Rust `GitConflictLines`. */
export type GitConflictLines = { path: string; stamp: string } & (
  | { form: "sides"; places: GitConflictPlace[]; shown: number; total: number }
  /** `oneSide`: the other side deleted it. `asItStands`: marks that do not pair up, or none any more. */
  | { form: "oneSide" | "asItStands"; lines: string[]; shown: number; total: number }
  | { form: "none"; why: "secret" | "binary" | "tooLarge" | "unreadable" }
);

/** The press did not happen, and these files' text or staging is not as before it. `reason` may be empty. */
export interface GitNotBack {
  state: "notBack";
  paths: string[];
  reason: string;
}

/** Rust `GitSettleAnswer`. All but `settled` and `notBack` changed nothing. */
export type GitSettleAnswer =
  /** `putBack`, for `gitPutBack`, when it replaced an edit. */
  | { state: "settled"; putBack: number | null }
  | { state: "changed" }
  /** The edit it would replace cannot be held; only `replace` goes on. */
  | { state: "asks" }
  | { state: "locked"; file: string }
  | GitNotBack;

/** Rust `GitAbortQuestion`. */
export type GitAbortQuestion =
  /** `conflicted` go for good; `kept` go and can be put back. */
  | { state: "asks"; question: string; conflicted: string[]; kept: string[] }
  /** Only a person can move these out of the way. */
  | { state: "waits"; paths: string[] }
  | { state: "gitTooOld" | "severalHeads"; command: string }
  | { state: "none" };

/** Rust `GitAbortAnswer`. All but `aborted` and `notBack` changed nothing. */
export type GitAbortAnswer =
  | { state: "aborted"; putBack: number | null; kept: string[] }
  | { state: "changed" }
  | { state: "refused"; reason: string }
  | { state: "locked"; file: string }
  | GitNotBack;

/** Rust `GitFinishAnswer`: a commit's answer, or the files still open. `changed` without paths: no merge is stopped. */
export type GitFinishAnswer = GitCommitAnswer | { state: "notReady"; paths: string[] };

/** `null` when nothing is unfinished, and outside a repository. */
export async function gitStopped(vaultPath: string): Promise<GitStopped | null> {
  return (await nativeInvoke()?.<GitStopped | null>("git_stopped", { vaultPath })) ?? null;
}

/** `null` when the file is in no conflict. */
export async function gitConflictLines(vaultPath: string, path: string): Promise<GitConflictLines | null> {
  return (await nativeInvoke()?.<GitConflictLines | null>("git_conflict_lines", { vaultPath, path })) ?? null;
}

/** The bytes of one side of a picture in conflict. */
export async function gitConflictImage(vaultPath: string, path: string, side: "ours" | "theirs"): Promise<ArrayBuffer | null> {
  return (await nativeInvoke()?.<ArrayBuffer>("git_conflict_image", { vaultPath, path, side })) ?? null;
}

/** `replace` once the person has agreed to lose an edit that cannot be held. */
export async function gitConflictSettle(
  vaultPath: string,
  asked: { path: string; stamp: string; choice: GitSettleChoice; replace?: boolean },
): Promise<GitSettleAnswer | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return withinAppWriteWindow(vaultPath, async () => (await inTurn(vaultPath, "file", () => invoke<GitSettleAnswer | null>("git_conflict_settle", { vaultPath, ...asked }))) ?? null);
}

/** Changes nothing. */
export async function gitMergeAbortAsk(vaultPath: string): Promise<GitAbortQuestion | null> {
  return (await nativeInvoke()?.<GitAbortQuestion | null>("git_merge_abort_ask", { vaultPath })) ?? null;
}

/** `question` as it was asked, so that nothing goes that the person was not told of. */
export async function gitMergeAbort(vaultPath: string, question: string): Promise<GitAbortAnswer | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return withinAppWriteWindow(vaultPath, async () => (await inTurn(vaultPath, "merge", () => invoke<GitAbortAnswer | null>("git_merge_abort", { vaultPath, question }))) ?? null);
}

/** Commits all that is staged, once each conflict is settled as `files` shows it. `gitCommitStop` ends it. */
export async function gitMergeFinish(vaultPath: string, files: readonly Pick<GitShownFile, "path" | "stamp">[]): Promise<GitFinishAnswer | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return (await inTurn(vaultPath, "commit", () => invoke<GitFinishAnswer | null>("git_merge_finish", { vaultPath, files }))) ?? null;
}

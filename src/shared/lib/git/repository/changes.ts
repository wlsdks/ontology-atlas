import { nativeInvoke } from "@/shared/lib/desktop-shell/native-invoke";

import type { GitOperation } from "../tauri-git";

/**
 * Typed wrappers over `src-tauri/crates/git-review/src/repository_changes.rs`, which owns the contract; its real
 * answers stand in `tests/fixtures/git-screen/`. Without the app every wrapper returns `null`.
 */

export type GitFileKind = "text" | "binary" | "image" | "lfs" | "submodule" | "link" | "permissions";

/** Rust `NoTick`: Git or Atlas cannot commit this file alone. */
export type GitNoTick = "conflict" | "removedKept" | "ownRepository" | "filter" | "letterCase" | "sparse" | "lineEnds";

/** Rust `GitChangedRow`. */
export interface GitChangedRow {
  path: string;
  oldPath: string | null;
  /** Opaque: compared and sent back, never read. */
  stamp: string;
  change: "added" | "modified" | "deleted" | "renamed" | "conflict";
  kind: GitFileKind;
  /** Set for a document of the open folder. */
  document: { title: string | null; kind: string | null } | null;
  /** `null` where Git compares no lines, and for a secret name. */
  added: number | null;
  removed: number | null;
  bytes: number | null;
  target: string | null;
  submodule: { from: string | null; to: string | null; changedInside: boolean } | null;
  staged: "none" | "whole" | "partly";
  startsTicked: boolean;
  leftOut: "secret" | "partlyStaged" | "staged" | "tooLarge" | null;
  noTick: GitNoTick | null;
  canDiscard: boolean;
  /** Over a thousand changed lines, which `git_file_lines` answers only when asked to open it. */
  folded: boolean;
}

/** Rust `GitRepositoryChanges`. */
export interface GitRepositoryChanges {
  branch: string | null;
  /** `null` before the first commit. */
  head: string | null;
  detached: boolean;
  /** 5,000 at most, by kind and folder; the Git screen draws what was changed before what is new. */
  rows: GitChangedRow[];
  total: number;
  hooks: { commit: boolean; prePush: boolean };
  operation: GitOperation | null;
  /** Another Git was writing here during the read, so `rows` may be of a moment that is over. */
  lock: { file: string; forSeconds: number } | null;
  tookMs: number;
}

/** `null` outside a repository. */
export async function gitRepositoryChanges(vaultPath: string): Promise<GitRepositoryChanges | null> {
  return (await nativeInvoke()?.<GitRepositoryChanges | null>("git_repository_changes", { vaultPath })) ?? null;
}

/** Rust `GitLine`: `gap` stands between two places of a file. */
export interface GitLine {
  kind: "same" | "removed" | "added" | "gap";
  old: number | null;
  new: number | null;
  pieces: { text: string; marked: boolean }[];
}

/** Rust `NoLines`: why a file has no lines to draw. */
export type GitNoLines =
  | "secret" | "binary" | "image" | "lfs" | "submodule" | "link" | "permissions" | "folded" | "tooLarge" | "unreadable" | "noTick";

/** Rust `GitFileLines`. */
export interface GitFileLines {
  path: string;
  /** The state these lines are of; `null` for a past commit. */
  stamp: string | null;
  /** Changed lines in all, and those in `content`. */
  changed: number | null;
  shown: number;
  content: { form: "lines"; lines: GitLine[] } | { form: "none"; why: GitNoLines };
}

/** The most files one `gitFileLines` call answers; the rest of a longer list is left out. */
export const FILES_A_CALL = 20;

/**
 * The changed lines of `paths`, uncommitted or in `commit` against its first parent, in drawn order.
 * A folded file answers lines only when it is one of `open`, 3,000 at most.
 */
export async function gitFileLines(
  vaultPath: string,
  asked: { commit: string | null; paths: readonly string[]; open: readonly string[] },
): Promise<GitFileLines[] | null> {
  const files = asked.paths.map((path) => ({ path }));
  return (await nativeInvoke()?.<GitFileLines[] | null>("git_file_lines", { vaultPath, commit: asked.commit, files, open: asked.open })) ?? null;
}

/** Opens a changed file in the system's text editor; outside macOS, shows it in its folder. */
export async function gitOpenInEditor(vaultPath: string, path: string): Promise<void> {
  await nativeInvoke()?.("git_open_in_editor", { vaultPath, path });
}

import { nativeInvoke } from "@/shared/lib/desktop-shell/native-invoke";

import type { GitOperation } from "../tauri-git";

/**
 * Typed wrappers over `src-tauri/src/git/repository_changes.rs`, which owns the contract; its real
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
  /** 5,000 at most, in the order they are drawn. */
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

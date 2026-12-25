import { nativeInvoke } from "@/shared/lib/desktop-shell/native-invoke";

import type { GitOperation } from "../tauri-git";
import type { GitNoTick } from "./changes";
import { inTurn } from "./turn-wait";

/** Typed wrappers over `src-tauri/crates/git-review/src/repository_commit.rs`, which owns the contract. */

/** One file as the page shows it. The stamp says in which state it was shown. */
export interface GitShownFile {
  path: string;
  oldPath: string | null;
  stamp: string;
}

/** Rust `GitCommitAnswer`. `stillStaged` names files that look staged because another Git held the index. */
export type GitCommitAnswer =
  | {
      state: "committed";
      hash: string;
      /** All the commit holds, `alsoHeld` included. */
      files: number;
      /** What went in unticked, or in another state than shown. */
      alsoHeld: { path: string; oldPath: string | null }[];
      /** *Stop* came after the commit was made. */
      stopped: boolean;
      stillStaged: string[];
    }
  | { state: "changed"; paths: string[] }
  | { state: "notAllowed"; files: { path: string; why: GitNoTick }[] }
  | { state: "refused"; by: "hook" | "signing" | "git"; output: string[]; stillStaged: string[] }
  | { state: "stopped"; stillStaged: string[] }
  | { state: "locked"; file: string; stillStaged: string[] }
  | { state: "noIdentity" }
  | { state: "noSubject" }
  | { state: "branchMoved" }
  | { state: "operation"; operation: GitOperation };

/** Commits exactly `files`, running the repository's hooks for as long as they take. `null` outside a repository. */
export async function gitCommitChosen(
  vaultPath: string,
  asked: { subject: string; description: string | null; branch: string | null; files: readonly GitShownFile[] },
): Promise<GitCommitAnswer | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return (await inTurn(vaultPath, "commit", () => invoke<GitCommitAnswer | null>("git_commit_chosen", { vaultPath, ...asked }))) ?? null;
}

/** Ends the commit that runs, hooks included. Its own answer says whether it was made. */
export async function gitCommitStop(vaultPath: string): Promise<void> {
  await nativeInvoke()?.("git_commit_stop", { vaultPath });
}

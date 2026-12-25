import { nativeInvoke } from "@/shared/lib/desktop-shell/native-invoke";
import { withinAppWriteWindow } from "@/shared/lib/edit-provenance/app-write-windows";

import type { GitNoTick } from "./changes";
import type { GitShownFile } from "./commit";
import { inTurn } from "./turn-wait";

/** Typed wrappers over `src-tauri/crates/git-review/src/discard.rs` and `held_text.rs`, which own the contract. */

export type GitDiscardRefusal = "stagedApart" | "operation" | "nameTaken" | GitNoTick;

/** What the press would do. Rust `GitDiscardQuestion`. */
export type GitDiscardQuestion =
  | {
      state: "asks";
      goes: "lastCommit" | "trash" | "both";
      /** Changed places; `null` where they are not countable or would tell of a withheld file. */
      changes: number | null;
      /** The text can be put back until Atlas closes. */
      held: boolean;
      /** There is no room to hold it, and the file as it stands goes there. */
      instead: "trash" | null;
    }
  | { state: "changed" }
  | { state: "refused"; why: GitDiscardRefusal };

/** Rust `GitDiscardAnswer`. Everything but `done` changed nothing. */
export type GitDiscardAnswer =
  | {
      state: "done";
      /** For `gitPutBack`. */
      putBack: number | null;
      /** For `gitShowTrashed`. */
      trashed: number | null;
      stillStaged: string[];
    }
  /** The reason is the system's, in the person's language. */
  | { state: "trashFailed"; reason: string }
  | { state: "unsupported" }
  | { state: "changed" }
  | { state: "refused"; why: GitDiscardRefusal }
  | { state: "locked"; file: string };

/** Rust `GitPutBackAnswer`. `changedSince` wrote nothing, and `withheld` text is in no answer. */
export type GitPutBackAnswer =
  /** `unstaged`: it had been staged, and is so no longer. */
  | { state: "back"; unstaged: boolean }
  | { state: "gone" }
  | { state: "changedSince"; paths: string[]; withheld: boolean; canCopy: boolean };

export interface GitHeldFile {
  path: string;
  /** Puts this file alone back. */
  putBack: number;
  canCopy: boolean;
  withheld: boolean;
  /** The act brought back a file the person had deleted, so putting back deletes it again. */
  wasDeleted: boolean;
}

/** One act and the files of it that can still be put back. Rust `GitHeldAct`. */
export interface GitHeldAct {
  act: "discard" | "restore" | "side" | "abort";
  /** Milliseconds since 1970. */
  takenAt: number;
  /** Puts all of them back. */
  putBack: number;
  files: GitHeldFile[];
}

export async function gitDiscardAsk(vaultPath: string, file: GitShownFile): Promise<GitDiscardQuestion | null> {
  return (await nativeInvoke()?.<GitDiscardQuestion | null>("git_discard_ask", { vaultPath, ...file })) ?? null;
}

/** `held` and `instead` as the question said, so that nothing goes another way than the person agreed to. */
export async function gitDiscard(
  vaultPath: string,
  asked: GitShownFile & { held: boolean; instead: "trash" | null },
): Promise<GitDiscardAnswer | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return withinAppWriteWindow(vaultPath, async () => (await inTurn(vaultPath, "file", () => invoke<GitDiscardAnswer | null>("git_discard", { vaultPath, ...asked }))) ?? null);
}

/** The number of an act puts all its files back, that of a file only itself. */
export async function gitPutBack(vaultPath: string, putBack: number): Promise<GitPutBackAnswer | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  return withinAppWriteWindow(vaultPath, async () => (await inTurn(vaultPath, "file", () => invoke<GitPutBackAnswer | null>("git_put_back", { vaultPath, putBack }))) ?? null);
}

/** What can be put back, the latest act first. Asking also returns a file that an unexpected end of the app left aside. */
export async function gitHeldTexts(vaultPath: string): Promise<GitHeldAct[]> {
  return (await nativeInvoke()?.<GitHeldAct[] | null>("git_held_texts", { vaultPath })) ?? [];
}

/** The kept text, to copy; `null` when it is withheld or no longer held. */
export async function gitHeldText(vaultPath: string, putBack: number): Promise<string | null> {
  return (await nativeInvoke()?.<string | null>("git_held_text", { vaultPath, putBack })) ?? null;
}

export async function gitShowTrashed(vaultPath: string, trashed: number): Promise<void> {
  await nativeInvoke()?.("git_show_trashed", { vaultPath, trashed });
}

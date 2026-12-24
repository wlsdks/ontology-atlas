import type { GitChangedRow } from "@/shared/lib/git/repository/changes";
import type { GitShownFile } from "@/shared/lib/git/repository/commit";
import type { GitSettleAnswer, GitSettleChoice } from "@/shared/lib/git/repository/merge";
import type { GitDiscardAnswer, GitDiscardQuestion, GitHeldAct, GitPutBackAnswer } from "@/shared/lib/git/repository/discard";

import { folderMemory } from "./folder-memory";

/** The question that stands over one file, until it is answered. */
export interface FileQuestion {
  file: GitShownFile;
  change: GitChangedRow["change"];
  asks: Extract<GitDiscardQuestion, { state: "asks" }>;
}

/** A choice for a file in conflict that would take an edit nothing can hold. It waits for a yes. */
export interface SettleQuestion {
  path: string;
  stamp: string;
  choice: GitSettleChoice;
}

/** Why a choice for a file in conflict was not made. */
export type NotSettled = Exclude<GitSettleAnswer, { state: "settled" | "asks" }>;

/** Why a file was not thrown away. */
export type NotDiscarded = Exclude<GitDiscardAnswer | GitDiscardQuestion, { state: "done" | "asks" }>;

/** Where a sentence about a file stands when the list no longer has it. */
interface Place {
  path: string;
  /** Its place in the list as it was. */
  at: number;
  /** The held file whose row the press stood on; `null` for a press in the pane. */
  from: number | null;
}

/** What the last press on a file came to. It stands until the next act. */
export type FileSaid = Place &
  (
    | { kind: "notDiscarded"; why: NotDiscarded }
    | { kind: "discarded"; question: FileQuestion; done: Extract<GitDiscardAnswer, { state: "done" }> }
    /** A side took the place of an edit, which is held. */
    | { kind: "sideTaken"; putBack: number }
    | { kind: "notSettled"; why: NotSettled }
    | { kind: "putBack"; unstaged: boolean }
    | { kind: "notPutBack"; putBack: number; why: Exclude<GitPutBackAnswer, { state: "back" }> }
    | { kind: "failed"; error: unknown }
  );

export interface FileActs {
  asked: FileQuestion | null;
  settling: SettleQuestion | null;
  said: FileSaid | null;
  /** The texts Rust can still give back, the latest act first. */
  held: readonly GitHeldAct[];
  /** What the person had chosen for the next commit about the file of each such act: it comes back with the file. */
  chosen: ReadonlyMap<number, boolean>;
}

export const fileActs = folderMemory<FileActs>("git-file-acts", { asked: null, settling: null, said: null, held: [], chosen: new Map() });

/** What *Put back* beside this sentence gives back; `null` for a sentence without one. */
export function putBackOf(said: FileSaid | null): number | null {
  if (said?.kind === "discarded") return said.done.putBack;
  return said?.kind === "sideTaken" || said?.kind === "notPutBack" ? said.putBack : null;
}

/** The acts to list: not those whose *Put back* stands somewhere else, `aborted` with the aborted merge. */
export function heldBeside(held: readonly GitHeldAct[], shown: FileSaid | null, aborted: number | null): readonly GitHeldAct[] {
  const beside = shown?.kind === "notPutBack" ? null : putBackOf(shown);
  return held.filter((act) => act.putBack !== beside && act.putBack !== aborted);
}

/** Whether a sentence keeps its place in the pane after its file left the list. */
export const standsAlone = (said: FileSaid): boolean => !["putBack", "notDiscarded", "sideTaken", "notSettled"].includes(said.kind);

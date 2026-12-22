import type { GitChangedRow } from "@/shared/lib/git/repository/changes";
import type { GitShownFile } from "@/shared/lib/git/repository/commit";
import type { GitDiscardAnswer, GitDiscardQuestion, GitHeldAct, GitPutBackAnswer } from "@/shared/lib/git/repository/discard";

import { folderMemory } from "./folder-memory";

/** The question that stands over one file, until it is answered. */
export interface FileQuestion {
  file: GitShownFile;
  change: GitChangedRow["change"];
  asks: Extract<GitDiscardQuestion, { state: "asks" }>;
}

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
    | { kind: "putBack" }
    | { kind: "notPutBack"; putBack: number; why: Exclude<GitPutBackAnswer, { state: "back" }> }
    | { kind: "failed"; error: unknown }
  );

export interface FileActs {
  asked: FileQuestion | null;
  said: FileSaid | null;
  /** The texts Rust can still give back, the latest act first. */
  held: readonly GitHeldAct[];
  /** What the person had chosen for the next commit about the file of each such act: it comes back with the file. */
  chosen: ReadonlyMap<number, boolean>;
}

export const fileActs = folderMemory<FileActs>("git-file-acts", { asked: null, said: null, held: [], chosen: new Map() });

/** The acts to list: not the one whose *Put back* stands in the pane. */
export function heldBeside(held: readonly GitHeldAct[], shown: FileSaid | null): readonly GitHeldAct[] {
  const putBack = shown?.kind === "discarded" ? shown.done.putBack : null;
  return putBack === null ? held : held.filter((act) => act.putBack !== putBack);
}

/** Whether a sentence keeps its place in the pane after its file left the list. */
export const standsAlone = (said: FileSaid): boolean => said.kind !== "putBack" && said.kind !== "notDiscarded";

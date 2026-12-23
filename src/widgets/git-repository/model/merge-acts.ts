import type { GitAbortAnswer, GitAbortQuestion } from "@/shared/lib/git/repository/merge";

import { folderMemory } from "./folder-memory";

/** The question in the form's place, or the files that a person has to move first. */
export type AbortAsked = Extract<GitAbortQuestion, { state: "asks" | "waits" }>;

/** What the last press of *Abort merge* came to. It stands until the next act. */
export type AbortSaid = { kind: "answered"; answer: GitAbortAnswer } | { kind: "failed"; error: unknown };

export interface MergeActs {
  asked: AbortAsked | null;
  said: AbortSaid | null;
}

export const mergeActs = folderMemory<MergeActs>("git-merge-acts", { asked: null, said: null });

export type AbortDone = Extract<GitAbortAnswer, { state: "aborted" }>;

export function abortDone({ said }: MergeActs): AbortDone | null {
  return said?.kind === "answered" && said.answer.state === "aborted" ? said.answer : null;
}

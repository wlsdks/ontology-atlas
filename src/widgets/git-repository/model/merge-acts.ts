import type { GitAbortAnswer, GitAbortQuestion, GitStopped } from "@/shared/lib/git/repository/merge";

import { fileActs } from "./file-acts";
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

/** A question ends with the merge or the conflict it is about, or it would stand again in the next one. */
export function endAsked(vaultPath: string, stopped: GitStopped | null): void {
  if (!stopped && mergeActs.of(vaultPath).asked) mergeActs.change(vaultPath, { asked: null });
  const { settling } = fileActs.of(vaultPath);
  if (settling && !stopped?.files.some((file) => file.path === settling.path)) fileActs.change(vaultPath, { settling: null });
}

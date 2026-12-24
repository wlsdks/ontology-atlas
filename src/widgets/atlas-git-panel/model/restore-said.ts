import type { GitPutBackAnswer } from "@/shared/lib/git/repository/discard";
import type { GitRestoreOver, GitRestoreResult } from "@/shared/lib/git/tauri-git";

/** Where a text goes that Atlas has no room to keep. */
export type Unheld = Extract<GitRestoreResult, { state: "noRoom" }>["goes"];

/** A restore that waits for a yes, since its text cannot be kept. */
export interface UnheldQuestion {
  path: string;
  source: string;
  goes: Unheld;
}

/** What the last Discard, Restore or *Put back* in the tab came to. It stands until the next one. */
export type RestoreSaid =
  | {
      kind: "done";
      path: string;
      isDiscard: boolean;
      /** The person had deleted the document, so putting back deletes it again. */
      wasDeleted: boolean;
      /** Other documents, left as they are. */
      others: number;
      result: Extract<GitRestoreResult, { state: "done" }>;
    }
  /** `wasStaged`: only the text came back, not its place among the staged changes. */
  | { kind: "back"; path: string; wasStaged: boolean }
  | { kind: "notBack"; path: string; putBack: number; why: Exclude<GitPutBackAnswer, { state: "back" }> }
  | { kind: "failed"; error: unknown };

/** What *Put back* beside the sentence gives back; `null` for a sentence without one. */
export function putBackOf(said: RestoreSaid | null): number | null {
  if (said?.kind === "done") return said.result.putBack;
  return said?.kind === "notBack" && said.why.state === "changedSince" ? said.putBack : null;
}

export function backAfter(said: Exclude<RestoreSaid, { kind: "failed" }>): RestoreSaid {
  return { kind: "back", path: said.path, wasStaged: said.kind === "done" && said.result.wasStaged };
}

/** The question's own goes back with it, where the shown document still has the time it was asked about. */
export function overAgreed(over: Exclude<GitRestoreOver, { unheld: unknown }>, agreed: Unheld | null): GitRestoreOver {
  return agreed !== null && typeof over === "object" ? { unheld: { readAt: over.readAt, goes: agreed } } : over;
}

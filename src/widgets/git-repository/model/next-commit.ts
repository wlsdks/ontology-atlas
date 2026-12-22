import { parseNativeError } from "@/shared/lib/desktop-shell/native-error";
import type { GitCommitAnswer } from "@/shared/lib/git/repository/commit";

import { folderMemory } from "./folder-memory";
import { afterCommit, NO_TICKS, type Ticks } from "./ticks";

/** Where the push of *Commit and push* stands: `held` waits for the person to look at what else went in. */
export type PushStanding =
  | { state: "unasked" | "held" | "done" }
  /** Git's words, or a code of ours. */
  | { state: "failed"; why: string | null };

/** What the last press came to, shown until the next act. */
export type CommitSaid =
  | { kind: "answered"; answer: GitCommitAnswer; branch: string | null; push: PushStanding }
  | { kind: "failed"; error: unknown };

/** A commit or its push under way. It ends in Rust whatever screen the person is on by then. */
export interface CommitRun {
  step: "commit" | "push";
  /** It sends a commit made before, so what was prepared since stands. */
  pushesOnly: boolean;
  runsHooks: boolean;
  /** The files listed at the press: one that appears later was never left out. */
  listed: Parameters<typeof afterCommit>[1];
  sinceMs: number;
  /** It has taken long enough for the form to say so. */
  isShown: boolean;
  /** What it came to, held until the files are read again: the words never stand beside old rows. */
  outcome: CommitSaid | null;
}

/**
 * What a person has prepared of a folder's next commit. It outlives the screen, for a commit's hooks
 * run on after they left: one who comes back finds them running, or what they came to.
 */
export interface NextCommit {
  ticks: Ticks;
  title: string;
  /** `null` until *Add description*. */
  description: string | null;
  pushesToo: boolean;
  run: CommitRun | null;
  said: CommitSaid | null;
}

const NOTHING_PREPARED: NextCommit = { ticks: NO_TICKS, title: "", description: null, pushesToo: false, run: null, said: null };

export const { of: nextCommitOf, change: changeNextCommit, use: useNextCommit } = folderMemory(
  "git-next-commit",
  NOTHING_PREPARED,
  ({ title, description }) => `${title}${description ?? ""}`.trim() !== "",
);

/** A commit exists now that did not before the press. */
function wasMade(said: CommitSaid): boolean {
  if (said.kind === "answered") return said.answer.state === "committed";
  return parseNativeError(said.error).code === "commit-made-not-compared";
}

/**
 * Lays what a run came to over what was prepared, once the files are read again. After a commit the
 * words are used up; a refusal takes nothing away.
 */
export function landRun(next: NextCommit): NextCommit {
  const { run } = next;
  if (!run?.outcome) return next;
  const landed: NextCommit = { ...next, run: null, said: run.outcome };
  return !run.pushesOnly && wasMade(run.outcome) ? { ...landed, title: "", description: null, ticks: afterCommit(next.ticks, run.listed) } : landed;
}

/** The push of this commit was refused because the remote holds commits this computer does not. */
export function isRemoteAhead(said: CommitSaid | null, headHash: string | null | undefined): boolean {
  if (said?.kind !== "answered" || said.answer.state !== "committed" || said.push.state !== "failed") return false;
  // A pull puts another commit on top, and then there is something to push.
  return parseNativeError(said.push.why).code === "push-non-fast-forward" && headHash === said.answer.hash;
}

export function useIsRemoteAhead(vaultPath: string | null, headHash: string | null | undefined): boolean {
  const [{ said }] = useNextCommit(vaultPath ?? "");
  return isRemoteAhead(said, headHash);
}

/** What a person does next puts an answer out of date: a plain result always, one they still have to act on never. */
export function saidAfterAnEdit(said: CommitSaid | null): CommitSaid | null {
  if (said?.kind !== "answered") return said;
  // The files it names now say so themselves, on their rows and in the line under the presses.
  if (said.answer.state === "changed") return null;
  if (said.answer.state !== "committed") return said;
  const { alsoHeld, stillStaged } = said.answer;
  const isRead = alsoHeld.length === 0 && stillStaged.length === 0 && (said.push.state === "unasked" || said.push.state === "done");
  return isRead ? null : said;
}

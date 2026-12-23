import { parseNativeError } from "@/shared/lib/desktop-shell/native-error";
import type { GitFinishAnswer } from "@/shared/lib/git/repository/merge";
import type { GitStatusResult } from "@/shared/lib/git/tauri-git";

import { folderMemory } from "./folder-memory";
import { afterCommit, NO_TICKS, type Ticks } from "./ticks";

/** Where the push of *Commit and push* stands: `held` waits for the person to look at what else went in. */
export type PushStanding =
  | { state: "unasked" | "held" | "done" }
  /** Git's words, or a code of ours. */
  | { state: "failed"; why: string | null };

/** What the last press came to, shown until the next act. */
export type CommitSaid =
  | { kind: "answered"; answer: GitFinishAnswer; branch: string | null; push: PushStanding; endsMerge?: true }
  | { kind: "failed"; error: unknown };

/** A commit or its push under way. It ends in Rust whatever screen the person is on by then. */
export interface CommitRun {
  step: "commit" | "push";
  /** Only a commit uses up what was prepared: a merge has Git's own words, a push sends a commit made before. */
  of: "commit" | "merge" | "push";
  runsHooks: boolean;
  /** The files left out at the press. Asked later, the ticks no longer say it: a read drops those of files that went. */
  leftOut: readonly string[];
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
  /** Why *Finish merge* made no commit. It stands with that press and never with the form's. */
  notFinished: CommitSaid | null;
}

const NOTHING_PREPARED: NextCommit = { ticks: NO_TICKS, title: "", description: null, pushesToo: false, run: null, said: null, notFinished: null };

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
  if (run.of === "merge" && !wasMade(run.outcome)) return { ...next, run: null, notFinished: run.outcome };
  const landed: NextCommit = { ...next, run: null, said: run.outcome };
  return run.of === "commit" && wasMade(run.outcome) ? { ...landed, title: "", description: null, ticks: afterCommit(run.leftOut) } : landed;
}

/** The branch on show and its last commit. Another branch may stand on the same commit. */
type ShownHead = Pick<GitStatusResult, "branch" | "headHash">;

/** The push of this commit was refused because the remote holds commits this computer does not. */
export function isRemoteAhead(said: CommitSaid | null, now: ShownHead | null): boolean {
  if (said?.kind !== "answered" || said.answer.state !== "committed" || said.push.state !== "failed") return false;
  // A pull puts another commit on top, and then there is something to push.
  return parseNativeError(said.push.why).code === "push-non-fast-forward" && now?.headHash === said.answer.hash && now.branch === said.branch;
}

export function useIsRemoteAhead(vaultPath: string | null, now: ShownHead | null): boolean {
  const [{ said }] = useNextCommit(vaultPath ?? "");
  return isRemoteAhead(said, now);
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

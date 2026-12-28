import type { ListedRefs } from "@/shared/contract/git-history";
import { parseNativeError } from "@/shared/lib/desktop-shell/native-error";
import type { GitPullResult } from "@/shared/lib/git/tauri-git";
import { folderMemory } from "@/widgets/git-repository";

/** Uncommitted edits that a Pull left in a commit of their own. */
interface HeldEdits {
  in: "stash" | "commit";
  hash: string;
  /** The names of the repository as they were on the screen before the Pull: they tell nothing of this stash. */
  refsBefore: ListedRefs | null;
}

/** What the person has to know of their uncommitted work after a Pull. */
export interface PullNotice {
  /** The Pull this was last told by. */
  pull: number;
  /** How that Pull ended, where its own edits or texts are told of; `null` when all of it is older. */
  ending: "failed" | "overlapped" | null;
  /** The newest first. No later Pull names them, so they stand until the person closes them or the stash is gone. */
  edits: HeldEdits[];
  /** Texts in Git's folder. Every Pull names all that are left, so each answer replaces them. */
  kept: NonNullable<GitPullResult["kept"]>;
}

/** By the top of the repository, as the notice of a stash that was cut off. */
export const pullNotices = folderMemory<PullNotice>("git-pull-notice", { pull: 0, ending: null, edits: [], kept: [] });

/** These errors are told whole by the notice, so no line under the bar repeats them. */
const EDITS_IN = { "pull-edits-in-stash": "stash", "pull-edits-in-commit": "commit" } as const;
const TEXT_KEPT = "pull-text-kept";

/**
 * Keeps what a Pull says of the person's work, with the error it ended in, if any. Answers whether the
 * notice tells all of that error.
 */
export function tellOfPull(top: string, answer: GitPullResult | null, error: unknown, refsBefore: ListedRefs | null): boolean {
  const { code, detail } = error === null ? { code: null, detail: "" } : parseNativeError(error);
  const heldIn = code !== null && code in EDITS_IN ? EDITS_IN[code as keyof typeof EDITS_IN] : null;
  const isTold = heldIn !== null || code === TEXT_KEPT;
  // One that failed without an answer, offline for example, says nothing of what an earlier one left.
  if (answer === null && !isTold) return false;
  const edits: HeldEdits[] = [];
  if (heldIn !== null) edits.push({ in: heldIn, hash: detail, refsBefore });
  if (answer?.stash !== undefined) edits.push({ in: "stash", hash: answer.stash, refsBefore });
  const before = pullNotices.of(top);
  pullNotices.change(top, {
    pull: before.pull + 1,
    // A merge that stopped at a conflict is open, so that Pull did not simply fail.
    ending: answer?.ok ? (edits.length > 0 ? "overlapped" : null) : isTold || (edits.length > 0 && code !== "pull-conflict") ? "failed" : null,
    edits: [...edits, ...before.edits],
    kept: answer?.kept ?? [],
  });
  return isTold;
}

export const closePullNotice = (top: string) => pullNotices.change(top, { ending: null, edits: [], kept: [] });

/** What of it still stands: a stash that was popped or deleted since holds nothing any more. */
export function standingOfPull(notice: PullNotice, refs: ListedRefs | null): PullNotice | null {
  const stands = (edits: HeldEdits) =>
    edits.in === "commit" || refs === null || refs === edits.refsBefore || refs.leftOut.stashes > 0 || refs.stashes.some((stash) => stash.hash === edits.hash);
  const edits = notice.edits.filter(stands);
  if (edits.length + notice.kept.length === 0) return null;
  return { ...notice, edits, ending: notice.ending === "overlapped" && edits[0] !== notice.edits[0] ? null : notice.ending };
}

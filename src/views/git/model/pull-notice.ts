import type { ListedRefs } from "@/shared/contract/git-history";
import { parseNativeError } from "@/shared/lib/desktop-shell/native-error";
import type { GitPullResult } from "@/shared/lib/git/tauri-git";
import { folderMemory } from "@/widgets/git-repository";

/** Uncommitted edits that a Pull left in a commit of their own. */
interface HeldEdits {
  in: "stash" | "commit";
  hash: string;
  /** Of the last Pull, of one that was cut off and that a later one found, or told by a Pull before the last. */
  from: "now" | "cut-off" | "before";
  /** The names of the repository as they were on the screen before the Pull: they tell nothing of this stash. */
  refsBefore: ListedRefs | null;
}

/** What the person has to know of their uncommitted work after a Pull. */
export interface PullNotice {
  /** The Pull this was last told by. */
  pull: number;
  /** How that Pull ended, where its own edits or texts are told of; `null` when all of it is older. */
  ending: "failed" | "pulled" | null;
  /** Why it failed, as Rust coded it. */
  reason: string | null;
  /** The newest first. No later Pull names them, so they stand until the person closes them or the stash is gone. */
  edits: HeldEdits[];
  /** Texts in Git's folder. Every Pull names all that are left, so each answer replaces them. */
  kept: NonNullable<GitPullResult["kept"]>;
}

/** By the top of the repository, as the notice of a stash that was cut off. */
export const pullNotices = folderMemory<PullNotice>("git-pull-notice", { pull: 0, ending: null, reason: null, edits: [], kept: [] });

/** Keeps what a Pull says of the person's work, with why it failed, so that one notice tells all of it. */
export function tellOfPull(top: string, answer: GitPullResult, refsBefore: ListedRefs | null): void {
  const heldIn = (kind: HeldEdits["in"], from: HeldEdits["from"], hashes: readonly string[] = []) => hashes.toReversed().map((hash) => ({ in: kind, hash, from, refsBefore }));
  const own = [...heldIn("stash", "now", answer.stashes), ...heldIn("commit", "now", answer.commits)];
  const edits = [...own, ...heldIn("stash", "cut-off", answer.earlierStashes), ...heldIn("commit", "cut-off", answer.earlierCommits)];
  const before = pullNotices.of(top);
  const reason = answer.ok ? null : (answer.failed ?? null);
  pullNotices.change(top, {
    pull: before.pull + 1,
    // A merge that stopped at a conflict is open, so that Pull did not simply fail.
    ending: answer.ok ? (own.length > 0 ? "pulled" : null) : reason === null || parseNativeError(reason).code === "pull-conflict" ? null : "failed",
    reason,
    edits: [...edits, ...before.edits.filter(({ hash }) => !edits.some((each) => each.hash === hash)).map((each) => (each.from === "now" ? { ...each, from: "before" as const } : each))],
    kept: answer.kept ?? [],
  });
}

export const closePullNotice = (top: string) => pullNotices.change(top, { ending: null, reason: null, edits: [], kept: [] });

/** What of it still stands: a stash that was popped or deleted since holds nothing any more. */
export function standingOfPull(notice: PullNotice, refs: ListedRefs | null): PullNotice | null {
  const stands = (edits: HeldEdits) =>
    edits.in === "commit" || refs === null || refs === edits.refsBefore || refs.leftOut.stashes > 0 || refs.stashes.some((stash) => stash.hash === edits.hash);
  const edits = notice.edits.filter(stands);
  if (edits.length + notice.kept.length === 0) return null;
  return { ...notice, edits, ending: notice.ending === "pulled" && edits[0] !== notice.edits[0] ? null : notice.ending };
}

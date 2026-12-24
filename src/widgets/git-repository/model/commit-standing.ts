import type { GitStatusResult } from "@/shared/lib/git/tauri-git";

import type { PastCommits } from "./use-past-commits";

/**
 * Where a commit made here stands by now: on the branch on show, on one that is not on show, or not
 * known to be on its branch any more, as after a reset in a terminal.
 */
export type CommitStanding = "here" | "otherBranch" | "notSeen";

/** Whether the branch on show holds the commit: as its last, as one not pushed yet, or among its past ones. */
function holdsCommit({ headHash, aheadHashes }: Pick<GitStatusResult, "headHash" | "aheadHashes">, past: PastCommits | null, hash: string): boolean {
  if (!headHash) return false;
  // Commits read from another `HEAD` say nothing of this one.
  return headHash === hash || aheadHashes?.includes(hash) === true || (past?.from === headHash && past.commits.some((each) => each.hash === hash));
}

/** `listBranch` is the branch the changed files were read on, which may be newer or older than `status`. */
export function commitStanding(
  { hash, branch }: { hash: string; branch: string | null },
  status: Pick<GitStatusResult, "branch" | "headHash" | "aheadHashes">,
  listBranch: string | null,
  past: PastCommits | null,
): CommitStanding {
  if (branch === null || status.branch !== branch || listBranch !== branch) return "otherBranch";
  return holdsCommit(status, past, hash) ? "here" : "notSeen";
}

import type { GitStatusResult } from "@/shared/lib/git/tauri-git";

import type { PastCommits } from "./use-past-commits";

/**
 * Whether `git reset --soft HEAD~1` takes back the commit a person opened and nothing else: it is the
 * branch's newest, not a merge, a commit stands before it, and Git says that no remote holds it.
 */
export function canTakeBack(opened: string | null, status: Pick<GitStatusResult, "headHash" | "aheadHashes" | "hasOrigin">, past: PastCommits | null): boolean {
  if (opened === null || opened !== status.headHash) return false;
  const isOnlyHere = status.hasOrigin === false || status.aheadHashes?.includes(opened) === true;
  const [newest, before] = past?.commits ?? [];
  return isOnlyHere && newest?.hash === opened && !newest.merge && before !== undefined;
}

import { AHEAD_IDS_READ } from "@/shared/lib/git/tauri-git";
import type { CommitSplit, CommitStretch } from "./timeline-model";

/**
 * Which listed commits are only on this computer, decided by identity: the folder's list holds
 * only commits that touch the folder, while `ahead` and its ids are repository-wide, so a
 * position in the list says nothing about the upstream.
 *
 * Complexity: O(a + n) for a ids and n listed commits, one set built and one pass over the list.
 */

export interface CommitScopeInput {
  split: CommitSplit;
  /** Repository-wide commits the upstream lacks; `null` when not read. */
  ahead: number | null;
  /** The ids `ahead` counts, newest first, at most `AHEAD_IDS_READ`; absent from an older bridge. */
  aheadHashes: readonly string[] | undefined;
  /** Repository-wide commits only here that are not merges; absent from an older bridge. */
  aheadWithoutMerges: number | undefined;
  /** Of those, the ones touching the folder; absent from an older bridge. */
  aheadInFolder: number | undefined;
  /** The folder is part of a larger repository, so commits can lie outside it. */
  inSubfolder: boolean;
  /** The folder's commits read, newest first. */
  commits: readonly { hash: string }[];
}

export interface CommitScope {
  /** Each listed commit's stretch, in the list's order. */
  stretches: CommitStretch[];
  /** The listed commits only here. */
  unpushed: ReadonlySet<string>;
  /** The stretch of any commit by its id, listed or not (a document's own history). */
  stretchOf: (hash: string) => CommitStretch;
  /**
   * Commits only here, merges left out, that touch nothing in the folder: what the repository-wide
   * Push count holds beyond the folder's list. `"maybe"` when an older bridge cannot say, `null`
   * when there are none to name or it is not known.
   */
  outsideFolder: number | "maybe" | null;
}

export function readCommitScope(input: CommitScopeInput): CommitScope {
  const { split, commits } = input;
  if (split === "local") {
    return {
      stretches: commits.map(() => "unpushed"),
      unpushed: new Set(commits.map((commit) => commit.hash)),
      stretchOf: () => "unpushed",
      outsideFolder: null,
    };
  }
  const neutral = (outsideFolder: CommitScope["outsideFolder"]): CommitScope => ({
    stretches: commits.map(() => "commits"),
    unpushed: new Set(),
    stretchOf: () => "commits",
    outsideFolder,
  });
  if (split === "unknown" || input.ahead === null) return neutral(null);
  if (!input.aheadHashes) return neutral(input.inSubfolder && input.ahead > 0 ? "maybe" : null);

  const aheadIds = new Set(input.aheadHashes);
  // Under the cap the ids are the whole range, read with the list; past it the rest is unknown.
  const idsComplete = input.aheadHashes.length < AHEAD_IDS_READ || aheadIds.size >= input.ahead;
  const stretchOf = (hash: string): CommitStretch =>
    aheadIds.has(hash) ? "unpushed" : idsComplete ? "shared" : "commits";
  const stretches = commits.map((commit) => stretchOf(commit.hash));
  const unpushed = new Set(commits.filter((commit) => aheadIds.has(commit.hash)).map((commit) => commit.hash));
  return { stretches, unpushed, stretchOf, outsideFolder: outsideCount(input) };
}

/** At the repository's root nothing is outside the folder, an empty commit included. */
function outsideCount(input: CommitScopeInput): number | null {
  if (!input.inSubfolder || input.aheadWithoutMerges === undefined || input.aheadInFolder === undefined) return null;
  const outside = input.aheadWithoutMerges - input.aheadInFolder;
  return outside > 0 ? outside : null;
}

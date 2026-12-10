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
  /** The ids `ahead` counts, newest first, possibly cut short; absent from an older bridge. */
  aheadHashes: readonly string[] | undefined;
  /** The bridge cut `aheadHashes` short of every commit only here. */
  aheadIdsCut: boolean | undefined;
  /**
   * Repository-wide commits only here that are not merges, and those touching the folder; absent
   * at the repository's root, where nothing lies outside the folder, and from an older bridge.
   */
  aheadWithoutMerges: number | undefined;
  aheadInFolder: number | undefined;
  /** The folder is part of a larger repository: an older bridge's count may reach outside it. */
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
  // Uncut ids are the whole range, read after the list; past a cut the rest is unknown.
  const idsComplete = input.aheadIdsCut === false;
  const stretchOf = (hash: string): CommitStretch =>
    aheadIds.has(hash) ? "unpushed" : idsComplete ? "shared" : "commits";
  const stretches = commits.map((commit) => stretchOf(commit.hash));
  const unpushed = new Set(commits.filter((commit) => aheadIds.has(commit.hash)).map((commit) => commit.hash));
  return { stretches, unpushed, stretchOf, outsideFolder: outsideCount(input) };
}

function outsideCount(input: CommitScopeInput): number | null {
  if (input.aheadWithoutMerges === undefined || input.aheadInFolder === undefined) return null;
  const outside = input.aheadWithoutMerges - input.aheadInFolder;
  return outside > 0 ? outside : null;
}

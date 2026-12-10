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
  /** The ids `ahead` counts, newest first, possibly fewer than `ahead`; absent from an older bridge. */
  aheadHashes: readonly string[] | undefined;
  /** The folder's commits read, newest first. */
  commits: readonly { hash: string }[];
  /** Older commits of the folder exist below the last one read. */
  hasMore: boolean;
}

export interface CommitScope {
  /** Each listed commit's stretch, in the list's order. */
  stretches: CommitStretch[];
  /** The listed commits only here. */
  unpushed: ReadonlySet<string>;
  /** The stretch of any commit by its id, listed or not (a document's own history). */
  stretchOf: (hash: string) => CommitStretch;
  /**
   * Repository-wide commits only here that the folder's list does not hold; `null` when that is
   * not known (ids missing or cut short, or the list may not have reached them yet).
   */
  outsideFolder: number | null;
  /** Tracking, but the bridge sent no ids: no listed commit is claimed either way. */
  idsMissing: boolean;
}

export function readCommitScope(input: CommitScopeInput): CommitScope {
  const { split, commits } = input;
  if (split === "local") {
    return {
      stretches: commits.map(() => "unpushed"),
      unpushed: new Set(commits.map((commit) => commit.hash)),
      stretchOf: () => "unpushed",
      outsideFolder: 0,
      idsMissing: false,
    };
  }
  const neutral = (idsMissing: boolean): CommitScope => ({
    stretches: commits.map(() => "commits"),
    unpushed: new Set(),
    stretchOf: () => "commits",
    outsideFolder: null,
    idsMissing,
  });
  if (split === "unknown" || input.ahead === null) return neutral(false);
  if (!input.aheadHashes) return neutral(true);

  const ahead = input.ahead;
  const aheadIds = new Set(input.aheadHashes);
  // Ids cut short at the bridge's cap: a listed commit outside them may still be only here.
  const idsComplete = aheadIds.size >= ahead;
  const stretchOf = (hash: string): CommitStretch =>
    aheadIds.has(hash) ? "unpushed" : idsComplete ? "shared" : "commits";
  const stretches = commits.map((commit) => stretchOf(commit.hash));
  const unpushed = new Set(commits.filter((commit) => aheadIds.has(commit.hash)).map((commit) => commit.hash));

  /*
   * The folder's log and the ids walk history in one newest-first order, so once the list reaches
   * a commit the upstream holds, every commit only here that touches the folder is above it.
   */
  const reachedShared = unpushed.size < commits.length;
  const listCovers = !input.hasMore || reachedShared;
  const missing = Math.max(0, ahead - unpushed.size);
  const outsideFolder = !idsComplete ? null : missing === 0 ? 0 : listCovers ? missing : null;
  return { stretches, unpushed, stretchOf, outsideFolder, idsMissing: false };
}

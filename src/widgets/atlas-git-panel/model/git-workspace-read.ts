import {
  gitDiff,
  gitHistory,
  gitStatus,
  type GitChangeCounts,
  type GitChangeEntry,
  type GitCommitInfo,
  type GitStatusResult,
} from "@/shared/lib/git/tauri-git";

export type GitWorkspaceRead = {
  status: GitStatusResult;
  changes: GitChangeEntry[];
  /** The subject Rust predicts for `changes`, from the same `git_diff` reply. */
  summary: string;
  /** `changes` by status, from the same reply, so the counts never disagree with the list. */
  counts: GitChangeCounts;
  diffText: string;
  diffTooLarge: boolean;
  history: GitCommitInfo[];
  historyHasMore: boolean;
};

/**
 * One workspace read plus the instant it was read at, which is what the panel remembers
 * across a route change (`shared/lib/navigation/route-arrival-memory.ts`).
 */
export type GitWorkspaceMemory = {
  read: GitWorkspaceRead;
  referenceMs: number;
};

/** The counts of no changes: what the panel shows before `git_diff` answers. */
export const NO_CHANGE_COUNTS: GitChangeCounts = Object.freeze({
  added: 0,
  modified: 0,
  deleted: 0,
  renamed: 0,
  total: 0,
});

/** Steps read per page, about what one column holds at a 14-inch height. */
export const HISTORY_PAGE = 10;

/**
 * Reads one step past the limit so the list knows whether older steps exist, rather than
 * guessing from a count that happens to equal the page size.
 */
export async function readGitHistoryPage(
  vaultPath: string,
  limit: number,
): Promise<{ history: GitCommitInfo[]; historyHasMore: boolean }> {
  const rows = (await gitHistory(vaultPath, limit + 1)) ?? [];
  return { history: rows.slice(0, limit), historyHasMore: rows.length > limit };
}

/**
 * History is read before the status: a commit made between the two reads is then missing from
 * the list or counted as only here, never listed without its id and so drawn as pushed. The diff
 * needs neither, so it starts at once.
 */
export async function readGitWorkspace(
  vaultPath: string,
  historyLimit: number,
): Promise<GitWorkspaceRead | null> {
  // Held as values: outside a repository neither is used, and the status below says so without an error.
  const diffRead = gitDiff(vaultPath).then((diff) => ({ diff }), (error: unknown) => ({ error }));
  const early = await readGitHistoryPage(vaultPath, historyLimit).then((page) => ({ page }), (error: unknown) => ({ error }));
  const status = await gitStatus(vaultPath);
  if (!status) return null;
  if (!status.initialized) {
    return {
      status,
      changes: [],
      summary: "",
      counts: NO_CHANGE_COUNTS,
      diffText: "",
      diffTooLarge: false,
      history: [],
      historyHasMore: false,
    };
  }
  // Inside one, a failed diff throws, and a failed early history page is asked again and throws.
  const [diffOutcome, page] = await Promise.all([diffRead, "page" in early ? early.page : readGitHistoryPage(vaultPath, historyLimit)]);
  if ("error" in diffOutcome) throw diffOutcome.error;
  const { diff } = diffOutcome;
  return {
    status,
    changes: diff?.files ?? [],
    summary: diff?.summary ?? "",
    counts: diff?.counts ?? NO_CHANGE_COUNTS,
    diffText: diff?.diff ?? "",
    diffTooLarge: diff?.tooLarge ?? false,
    ...page,
  };
}

import {
  gitDiff,
  gitHistory,
  gitStatus,
  type GitChangeEntry,
  type GitCommitInfo,
  type GitStatusResult,
} from "@/shared/lib/git/tauri-git";

export type GitWorkspaceRead = {
  status: GitStatusResult;
  changes: GitChangeEntry[];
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
  const diffRead = gitDiff(vaultPath);
  // Outside a repository the diff is never awaited; handled here so its failure stays quiet.
  diffRead.catch(() => undefined);
  // Outside a repository the history read fails too; the status below says so without an error.
  const early = await readGitHistoryPage(vaultPath, historyLimit).catch(() => null);
  const status = await gitStatus(vaultPath);
  if (!status) return null;
  if (!status.initialized) {
    return { status, changes: [], diffText: "", diffTooLarge: false, history: [], historyHasMore: false };
  }
  const [diff, page] = await Promise.all([diffRead, early ?? readGitHistoryPage(vaultPath, historyLimit)]);
  return {
    status,
    changes: diff?.files ?? [],
    diffText: diff?.diff ?? "",
    diffTooLarge: diff?.tooLarge ?? false,
    ...page,
  };
}

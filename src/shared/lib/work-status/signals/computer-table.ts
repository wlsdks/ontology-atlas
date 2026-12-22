import type { WorktreeActivity } from '../tauri-work-status';

/** The files a row may name as an agent's own: uncommitted first, then committed on the branch. */
export interface CreditedFiles {
  names: string[];
  /** Every file, so "+N" stays true past the names read. */
  total: number;
}

/**
 * The files of a worktree credited to its agent, or `null` when two or more agents share the
 * folder (none of them may claim a file) or nothing was read. O(files).
 */
export function creditedFilesOf(activity: WorktreeActivity | undefined, holders: number): CreditedFiles | null {
  if (!activity || holders > 1) return null;
  const uncommitted = activity.files.map(file => file.path);
  const names = [...new Set([...uncommitted, ...activity.committedFiles])];
  const moreUncommitted = Math.max(0, (activity.uncommitted ?? uncommitted.length) - uncommitted.length);
  const moreCommitted = Math.max(0, (activity.committedCount ?? activity.committedFiles.length) - activity.committedFiles.length);
  return { names, total: names.length + moreUncommitted + moreCommitted };
}

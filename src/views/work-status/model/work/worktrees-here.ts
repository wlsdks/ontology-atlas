import type { WorktreeActivity, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

export interface WorktreeHere {
  folder: string;
  branch: string;
  /** An agent that Atlas did not start works in it. */
  hasAgent: boolean;
  /** `null` until it was counted. */
  uncommitted: number | null;
  committedAtMs: number | null;
}

/**
 * The worktrees a new one need not be made for: not the open folder, not the main checkout, and none a task of Atlas works
 * in, as that one is on the list. Those nobody works in come first, and of them the one with the newest commit.
 */
export function worktreesHereOf(worktrees: readonly WorktreeRow[], activity: ReadonlyMap<string, WorktreeActivity>, root: string, taskFolders: ReadonlySet<string>): WorktreeHere[] {
  return worktrees
    .flatMap(({ id, path, branch, missing, mainCheckout, lastCommitAt, agentProcesses }): WorktreeHere[] =>
      branch === null || missing || mainCheckout || path === root || taskFolders.has(path)
        ? []
        : [{ folder: path, branch, hasAgent: agentProcesses.some(({ standsHere }) => standsHere), uncommitted: activity.get(id)?.uncommitted ?? null, committedAtMs: lastCommitAt === null ? null : lastCommitAt * 1000 }])
    .sort((one, other) => Number(one.hasAgent) - Number(other.hasAgent) || (other.committedAtMs ?? 0) - (one.committedAtMs ?? 0));
}

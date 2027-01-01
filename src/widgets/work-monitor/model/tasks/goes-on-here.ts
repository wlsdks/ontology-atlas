import { pidOfAgentKey, type RunningAgent } from '@/shared/lib/work-status/signals/running-board';
import type { WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

/** What a press makes of the folder a session ended in: a task of its worktree, the same with a new branch first, or a terminal of the project's own folder. */
export type GoesOnIn = 'worktree' | 'worktreeWithoutBranch' | 'ownFolder';

export interface GoesOnHere {
  /** The program whose conversation it is. */
  pid: number;
  in: GoesOnIn;
}

const placeIn = ({ mainCheckout, branch }: WorktreeRow): GoesOnIn => (mainCheckout ? 'ownFolder' : branch === null ? 'worktreeWithoutBranch' : 'worktree');

/**
 * How the conversation of a session may go on in a terminal of Atlas once it has ended; `null` where that
 * cannot be: only Claude Code's own list names a conversation. Rust asks all of it again at the press.
 */
export function goesOnHereOf({ tool, key, isVisitor, worktreeId }: RunningAgent, worktrees: readonly WorktreeRow[], isListRead: boolean): GoesOnHere | null {
  const worktree = worktrees.find(({ id }) => id === worktreeId);
  const pid = tool === 'claudeCode' && isListRead && !isVisitor ? pidOfAgentKey(key) : null;
  return pid === null || worktree === undefined || worktree.missing ? null : { pid, in: placeIn(worktree) };
}

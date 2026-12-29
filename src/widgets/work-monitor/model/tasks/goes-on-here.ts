import { pidOfAgentKey, type RunningAgent } from '@/shared/lib/work-status/signals/running-board';
import type { WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

/**
 * The program whose conversation may go on in a terminal of Atlas once it has ended; `null` where that
 * cannot be: only Claude Code's own list names a conversation, and a task works in a worktree with a
 * branch beside the main checkout alone. Rust asks all of it again at the press.
 */
export function goesOnHereOf({ tool, key, isVisitor, worktreeId }: RunningAgent, worktrees: readonly WorktreeRow[], isListRead: boolean): number | null {
  const worktree = worktrees.find(({ id }) => id === worktreeId);
  const isBeside = worktree !== undefined && !worktree.mainCheckout && !worktree.missing && worktree.branch !== null;
  return tool === 'claudeCode' && isListRead && !isVisitor && isBeside ? pidOfAgentKey(key) : null;
}

import type { WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

/** Whether an agent program works in the worktree. */
export const isHeld = (worktree: Pick<WorktreeRow, 'agentProcesses'>): boolean => worktree.agentProcesses.length > 0;

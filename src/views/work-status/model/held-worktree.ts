import type { WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

/** Whether an agent works in the worktree: one of a program Atlas found, or one Atlas started. */
export const isHeld = (worktree: Pick<WorktreeRow, 'agentProcesses' | 'acpPids'>): boolean => worktree.agentProcesses.length > 0 || worktree.acpPids.length > 0;

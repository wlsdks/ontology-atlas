import type { WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';

/** Whether a worktree has something of its own to list: files not committed, or commits the main branch lacks. */
export const hasChanges = ({ uncommitted, commits, onBase }: WorktreeActivity): boolean => (uncommitted ?? 0) > 0 || (!onBase && (commits?.length ?? 0) > 0);

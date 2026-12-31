import type { WorkStatusSnapshot, WorktreeProcess, WorktreeRow } from '@/shared/contract/work-status';

/** A board with nothing on it, and what the test says of it. */
export const boardAnswer = (patch: Partial<WorkStatusSnapshot> = {}): WorkStatusSnapshot => ({
  status: 'ready', root: '/repo', repository: 'repo', host: null, hasRemote: true, baseBranch: 'main', agentProcessesRead: { kind: 'known' }, loadRead: { kind: 'known' }, worktrees: [], whole: true, ...patch,
});

/** A worktree nobody works in, one commit ahead of the base, and what the test says of it. */
export const worktreeAnswer = (id: string, patch: Partial<WorktreeRow> = {}): WorktreeRow => ({
  id, path: `/repo/${id}`, branch: id, head: 'abc', mainCheckout: false, missing: false, standing: 'ahead', ahead: 1, lastCommitAt: 1, lastCommitAuthor: null, lock: null, agentProcesses: [], ...patch,
});

/** A Claude Code program the process list shows, and what the test says of it. */
export const processAnswer = (pid: number, patch: Partial<WorktreeProcess> = {}): WorktreeProcess => ({ pid, tool: 'claudeCode', startedAt: 1, standsHere: true, terminal: null, ...patch });

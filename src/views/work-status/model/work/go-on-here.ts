import '@/shared/contract/ended-sessions';
import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { pidOfAgentKey, type RunningAgent } from '@/shared/lib/work-status/signals/running-board';
import type { WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

import { SIZE_BEFORE_SHOWN } from './work-desk';

export type WentOn = { is: 'opened'; task: string } | { is: 'failed'; failure: unknown } | { is: 'unknown' };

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

export const pressGoOn = (pid: number, repositoryPath: string, task: string) => offerAndPress('ended_session_go_on', { pid, repositoryPath, task, ...SIZE_BEFORE_SHOWN });

interface Desk {
  refresh: () => Promise<unknown>;
  read: () => { tasks: readonly { id: string }[] | null };
}

/** Goes on with the conversation of the ended program `pid` as a task of its worktree in the project `repository`. */
export async function goOnHere(pid: number, repository: string, desk: Desk, press = pressGoOn): Promise<WentOn> {
  const task = crypto.randomUUID();
  const pressed = await press(pid, repository, task);
  await desk.refresh();
  // The list tells, also where the answer was lost.
  if (desk.read().tasks?.some(({ id }) => id === task)) return { is: 'opened', task };
  if (pressed.kind === 'failed') return { is: 'failed', failure: pressed.failure };
  const became = pressed.kind === 'ok' ? pressed.value[0] : undefined;
  return became?.kind === 'not-done' ? { is: 'failed', failure: became.failure } : { is: 'unknown' };
}

import { pageTalkWire, talkProgramOf } from '@/features/agent-talk';
import type { AgentRuntimeStatus } from '@/shared/lib/agent-chat/agent-runtimes';

import { keptPanels } from './kept-panels';

/** Whether a message of `folder` is on its way to this agent, which no list has yet. */
const isAtWorkIn = (folder: string, runtimeId: string) =>
  keptPanels.read().some(({ busy, props }) => busy && props.vaultRoot === folder && props.runtimeId === runtimeId);

/**
 * Says of each signed-out agent whether it has a chat in `folder`, open or kept. Such a chat stays: whether it can go
 * on is found as its next message starts, since another account than the one that was asked may answer in it. `here`:
 * the agents that answer now, which stay where the chats could not be read.
 */
export async function withChatsHere<T extends Pick<AgentRuntimeStatus, 'id' | 'state' | 'hasChatHere'>>(
  runtimes: readonly T[],
  folder: string | null,
  here: ReadonlySet<string>,
): Promise<T[]> {
  if (folder === null || !runtimes.some(({ state }) => state === 'login-needed')) return [...runtimes];
  const { talks, isWhole } = await pageTalkWire.list({ folder, fix: null });
  const has = (id: string) =>
    isAtWorkIn(folder, id) || talks.some(({ program, goesOn }) => program === talkProgramOf(id) && goesOn !== 'gone') || (!isWhole && here.has(id));
  return runtimes.map((runtime) => (runtime.state === 'login-needed' ? { ...runtime, hasChatHere: has(runtime.id) } : runtime));
}

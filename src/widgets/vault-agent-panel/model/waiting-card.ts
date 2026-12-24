import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import type { PublishedChatWait } from '@/shared/lib/agent-chat/chat-waits';

import type { Conversation } from './conversation-store';
import { writeTouchedPaths } from './write-touched-paths';

/** The conversation's open card as other screens list it; it is answered only in the panel. */
export function waitingCard(folder: string | null, conversation: Pick<Conversation, 'id' | 'approval' | 'turns'>, agent: string | null): PublishedChatWait | null {
  const { id, approval, turns } = conversation;
  if (!folder || approval?.status !== 'pending') return null;
  const [first] = approval.calls;
  const asked = turns.at(-1)?.events[0];
  return {
    key: `built-in:${id}:${approval.id}`,
    agent,
    folderName: folder.split(/[\\/]/).findLast(Boolean) ?? null,
    folderRoot: folder,
    ask: { action: 'edit', target: (first && writeTouchedPaths(first.name, first.args)?.[0]) ?? null },
    request: asked?.kind === 'user' ? asked.text : null,
    door: DESTINATION_ADDRESS.map,
    answer: { kind: 'openThere' },
  };
}

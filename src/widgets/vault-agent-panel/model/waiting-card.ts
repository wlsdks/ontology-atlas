import type { WaitingToolCall } from '@/features/vault-agent';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import type { ChatWaitAsk, PublishedChatWait } from '@/shared/lib/agent-chat/chat-waits';

import { agentName } from './agent-name';
import { conversationKey, type Conversation } from './conversation-store';
import { writeTouchedPaths } from './write-touched-paths';

function askOf(calls: readonly WaitingToolCall[]): ChatWaitAsk {
  const named = calls.map((call) => writeTouchedPaths(call.name, call.args));
  const files = [...new Set(named.flatMap((paths) => paths ?? []))];
  return { action: 'edit', target: files.join(', ') || null, card: { changes: calls.length, files, isWhole: !named.includes(null) } };
}

/** The conversation's open card as other screens list it; it is answered only in the panel. */
export function waitingCard(folder: string | null, conversation: Pick<Conversation, 'id' | 'approval' | 'turns' | 'connection'>): PublishedChatWait | null {
  const { id, approval, turns } = conversation;
  if (!folder || approval?.status !== 'pending') return null;
  const asked = turns.at(-1)?.events[0];
  return {
    key: `${conversationKey(id)}:${approval.id}`,
    agent: agentName(conversation.connection),
    folderName: folder.split(/[\\/]/).findLast(Boolean) ?? null,
    folderRoot: folder,
    ask: askOf(approval.calls),
    request: asked?.kind === 'user' ? asked.text : null,
    door: DESTINATION_ADDRESS.map,
    answer: { kind: 'openThere' },
  };
}

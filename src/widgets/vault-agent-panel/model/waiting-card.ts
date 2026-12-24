import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import type { PublishedChatWait } from '@/shared/lib/agent-chat/chat-waits';

import type { AgentConnection, Conversation } from './conversation-store';
import { writeTouchedPaths } from './write-touched-paths';

/** Vendors' own names, one in every language, so the app's layout need not load the panel's words. */
const VENDOR_NAME = { anthropic: 'Anthropic', openai: 'OpenAI', gemini: 'Google Gemini', local: null };

/** Who answers, as another screen names it: the vendor, or the local model. */
export const agentName = (connection: AgentConnection | null): string | null =>
  connection && (connection.localEndpoint?.model ?? VENDOR_NAME[connection.provider]);

/** The conversation's open card as other screens list it; it is answered only in the panel. */
export function waitingCard(folder: string | null, conversation: Pick<Conversation, 'id' | 'approval' | 'turns' | 'connection'>): PublishedChatWait | null {
  const { id, approval, turns } = conversation;
  if (!folder || approval?.status !== 'pending') return null;
  const [first] = approval.calls;
  const asked = turns.at(-1)?.events[0];
  return {
    key: `built-in:${id}:${approval.id}`,
    agent: agentName(conversation.connection),
    folderName: folder.split(/[\\/]/).findLast(Boolean) ?? null,
    folderRoot: folder,
    ask: { action: 'edit', target: (first && writeTouchedPaths(first.name, first.args)?.[0]) ?? null },
    request: asked?.kind === 'user' ? asked.text : null,
    door: DESTINATION_ADDRESS.map,
    answer: { kind: 'openThere' },
  };
}

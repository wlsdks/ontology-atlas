import { isFirstQuestion, type SessionTalk } from '@/features/agent-talk';
import { usePublishChatWait } from '@/shared/lib/agent-chat/chat-waits';
import type { AppAddress } from '@/shared/lib/navigation/app-address';

import type { ChatT, TalkTurnRequest } from '../chat-panel-props';
import { useProgramOfPanel } from './program-context';
import { lineKeyOf } from './TalkTerminal';

/**
 * What the program asks in its terminal before a conversation begins, told to every screen while it
 * waits: the agent's own list does not name the conversation yet, and the terminal may be out of sight.
 */
export function useFirstQuestion({ t, needs, sessionId, vaultRoot, folderName, door }: {
  t: ChatT;
  needs: SessionTalk['needs'];
  sessionId: string | null;
  vaultRoot: string | null;
  folderName: string | null;
  door: AppAddress | null;
}): TalkTurnRequest | null {
  const { program, name } = useProgramOfPanel();
  const question = isFirstQuestion(needs) && sessionId !== null
    ? { action: 'unknown' as const, target: t(`talk.away.${lineKeyOf(needs, program)}`, { program: name }), waitKey: `first-question:${sessionId}` }
    : null;
  usePublishChatWait(question && {
    key: question.waitKey,
    agent: name,
    folderName,
    folderRoot: vaultRoot,
    ask: { action: 'other', target: question.target, targetIs: 'title', isInTerminal: true },
    door,
    answer: { kind: 'openThere' },
  });
  return question;
}

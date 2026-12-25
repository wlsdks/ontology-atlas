import { useTranslations } from 'use-intl';

import { useAgentDoctor } from '@/features/acp-doctor';
import { announceAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { TextPress } from '@/shared/ui/controls/text-press';

import type { ChatAgentEntry } from '../../model/chat-agents';

/** The connection check of one agent. A sign-in can lapse, or be made in a terminal, after the list was read. */
export function useCheckOf({ runtime, lane }: ChatAgentEntry) {
  return useAgentDoctor(runtime.id, announceAcpRuntimesChanged, {
    asText: true,
    // The chat's own row then has the one press that signs in.
    signsInAbove: lane.reason === 'signIn',
    onChecked: (checks) => {
      const login = checks.find((check) => check.id === 'login')?.state;
      const listAgrees = !(login === 'problem' && runtime.state === 'ready') && !(login === 'ok' && runtime.state === 'login-needed');
      if (!listAgrees) announceAcpRuntimesChanged();
    },
  });
}

export function OpenChatPress({ entry, disabled = false, onOpenChat }: { entry: ChatAgentEntry; disabled?: boolean; onOpenChat: (runtimeId: string) => void }) {
  const t = useTranslations('agents.board.chatAction');
  return (
    <TextPress lead disabled={disabled} aria-label={t('chatName', { agent: entry.label })} data-testid={`app-settings-runtime-chat-${entry.id}`} data-primary-action onClick={() => onOpenChat(entry.id)}>
      {t('chat')}
    </TextPress>
  );
}

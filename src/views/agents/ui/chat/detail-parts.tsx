import { useTranslations } from 'use-intl';

import { TextPress } from '@/shared/ui/controls/text-press';

import type { ChatAgentEntry } from '../../model/chat-agents';

export function OpenChatPress({ entry, disabled = false, onOpenChat }: { entry: ChatAgentEntry; disabled?: boolean; onOpenChat: (runtimeId: string) => void }) {
  const t = useTranslations('agents.board.chatAction');
  return (
    <TextPress lead disabled={disabled} aria-label={t('chatName', { agent: entry.label })} data-testid={`app-settings-runtime-chat-${entry.id}`} data-primary-action onClick={() => onOpenChat(entry.id)}>
      {t('chat')}
    </TextPress>
  );
}

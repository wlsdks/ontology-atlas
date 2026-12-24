import { useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { usePublishChatWait } from '@/shared/lib/agent-chat/chat-waits';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import { conversations } from '../model/conversation-store';
import { useConversationPermissions } from '../model/use-conversation-permissions';
import { waitingCard } from '../model/waiting-card';

/** Stands in the app's layout for the built-in agent's conversation: ends it with its permission, and tells every screen of its card. */
export function VaultAgentConversationKeeper() {
  const { handle, manifest } = useLocalVaultState('handle', 'manifest');
  const t = useTranslations('vaultAgentPanel');
  const folder = handle && manifest ? getTauriVaultRootPath(handle) ?? null : null;
  useConversationPermissions(folder);
  const conversation = useSyncExternalStore(conversations.subscribe, () => conversations.read(folder), () => conversations.read(null));
  const { connection } = conversation;
  const agent = connection && (connection.localEndpoint?.model ?? t(`provider.${connection.provider}`));
  usePublishChatWait(waitingCard(folder, conversation, agent));
  return null;
}

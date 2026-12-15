import { useTranslations } from 'use-intl';

import { LLM_AUDIT_LOG_RELATIVE_PATH } from '@/shared/lib/llm-connection/llm-audit-log';
import { revealTauriVaultFile } from '@/shared/lib/vault-folder/native-vault/tauri-vault-location';
import { AgentConnectionIdentity } from '@/shared/ui/agent-dock/agent-connection-identity';

import type { DirectConnection } from '../model/direct-connection';

/**
 * Who answers in the direct dock, and where what it reads goes. "Log" shows the audit file in
 * Finder, so the conversation stays on screen.
 */
export function AgentConnectionBlock({
  connection,
  vaultPath,
}: {
  connection: DirectConnection;
  vaultPath: string | null;
}) {
  const t = useTranslations('vaultAgentPanel');
  const tChat = useTranslations('acpChat');
  const log = vaultPath
    ? { label: t('connection.log'), onOpen: () => void revealTauriVaultFile(vaultPath, LLM_AUDIT_LOG_RELATIVE_PATH) }
    : null;
  switch (connection.kind) {
    case 'none':
      return <AgentConnectionIdentity kind="none" label={tChat('connection.label')} name={t('connection.noneName')} note={t('connection.noneNote')} />;
    case 'key':
      return (
        <AgentConnectionIdentity
          kind="key"
          label={tChat('connection.label')}
          name={t(`provider.${connection.provider}`)}
          badge={t('connection.badgeKey')}
          note={t('connection.noteKey', { host: connection.host })}
          log={log}
        />
      );
    case 'local':
      return (
        <AgentConnectionIdentity
          kind="local"
          label={tChat('connection.label')}
          name={connection.host}
          model={connection.model || null}
          badge={connection.onThisComputer ? t('connection.badgeLocal') : t('connection.badgeAddress')}
          note={connection.onThisComputer ? t('connection.noteLocal', { host: connection.host }) : t('connection.noteAddress', { host: connection.host })}
          log={log}
        />
      );
  }
}


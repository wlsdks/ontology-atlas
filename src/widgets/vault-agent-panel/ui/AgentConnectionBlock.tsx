import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';

import { LLM_AUDIT_LOG_RELATIVE_PATH } from '@/shared/lib/llm-connection/llm-audit-log';
import { tauriVaultFileExists } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import { revealTauriVaultFile } from '@/shared/lib/vault-folder/native-vault/tauri-vault-location';
import { AgentConnectionIdentity } from '@/shared/ui/agent-dock/agent-connection-identity';

import type { DirectConnection } from '../model/direct-connection';

/**
 * Who answers in the direct dock, and where what it reads goes. "Log" shows the audit file in
 * Finder, so the conversation stays on screen; it appears only once the file exists, since a
 * fresh folder has none to show.
 */
export function AgentConnectionBlock({
  connection,
  vaultPath,
  auditCount,
}: {
  connection: DirectConnection;
  vaultPath: string | null;
  /** Lines this conversation has logged; a change asks again whether the log exists. */
  auditCount: number;
}) {
  const t = useTranslations('vaultAgentPanel');
  const tChat = useTranslations('acpChat');
  const logExists = useLogExists(vaultPath, auditCount);
  // A reveal Finder refused says so in the note under the button, not nothing.
  const [revealFailed, setRevealFailed] = useState(false);
  const log = vaultPath && logExists
    ? {
        label: t('connection.log'),
        onOpen: () => {
          setRevealFailed(false);
          void revealTauriVaultFile(vaultPath, LLM_AUDIT_LOG_RELATIVE_PATH).catch(() => setRevealFailed(true));
        },
      }
    : null;
  const withReveal = (note: string) => (revealFailed && log ? `${note} ${t('connection.logRevealFailed')}` : note);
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
          note={withReveal(t('connection.noteKey', { host: connection.host }))}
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
          note={withReveal(connection.onThisComputer ? t('connection.noteLocal', { host: connection.host }) : t('connection.noteAddress', { host: connection.host }))}
          log={log}
        />
      );
  }
}


function useLogExists(vaultPath: string | null, auditCount: number): boolean {
  const [found, setFound] = useState<{ vaultPath: string; exists: boolean } | null>(null);
  useEffect(() => {
    if (!vaultPath) return undefined;
    let current = true;
    void tauriVaultFileExists(vaultPath, LLM_AUDIT_LOG_RELATIVE_PATH).then((exists) => {
      if (current) setFound({ vaultPath, exists });
    });
    return () => {
      current = false;
    };
  }, [vaultPath, auditCount]);
  return found?.vaultPath === vaultPath && found.exists;
}

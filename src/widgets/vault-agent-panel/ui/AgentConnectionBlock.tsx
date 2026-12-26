import { useEffect, useState, type ComponentProps } from 'react';
import { useTranslations } from 'use-intl';

import { SENT_LOG_RELATIVE_PATH } from '@/shared/lib/llm-connection/sent-log';
import { tauriVaultFileExists } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import { revealTauriVaultFile } from '@/shared/lib/vault-folder/native-vault/tauri-vault-location';
import { AgentConnectionIdentity, type AgentDockHost } from '@/shared/ui/agent-dock/agent-connection-identity';
import { TalkHead } from '@/shared/ui/agent-dock/talk-head';
import { controlClass } from '@/shared/ui/control-class';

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
  host = null,
  talkHead = null,
}: {
  connection: DirectConnection;
  vaultPath: string | null;
  /** Lines this conversation has logged; a change asks again whether the log exists. */
  auditCount: number;
  host?: AgentDockHost | null;
  /** Set under the title of the app's talk. */
  talkHead?: { hasBegun: boolean } | null;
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
          void revealTauriVaultFile(vaultPath, SENT_LOG_RELATIVE_PATH).catch(() => setRevealFailed(true));
        },
      }
    : null;
  const withReveal = (note: string) => (revealFailed && log ? `${note} ${t('connection.logRevealFailed')}` : note);
  const identity = identityOf();
  if (talkHead) {
    return (
      <TalkHead
        label={tChat('connection.label')}
        sentence={identity.note}
        action={log ? (
          <button type="button" data-testid="agent-connection-log" onClick={log.onOpen} className={controlClass({ shape: 'link', size: 'sm', tone: 'accent', hoverInk: 'strong', className: 'min-h-0' })}>{log.label}</button>
        ) : null}
        begun={talkHead.hasBegun ? { name: host?.name ?? null, agent: identity.name, model: identity.model, foldedAs: tChat('folderTalk.sent') } : null}
      />
    );
  }
  return <AgentConnectionIdentity host={host} label={tChat('connection.label')} {...identity} />;

  function identityOf(): Omit<ComponentProps<typeof AgentConnectionIdentity>, 'label' | 'host'> {
    switch (connection.kind) {
      case 'none':
        return { kind: 'none', name: t('connection.noneName'), note: t('connection.noneNote') };
      case 'key':
        return {
          kind: 'key', name: t(`provider.${connection.provider}`), badge: t('connection.badgeKey'),
          note: withReveal(t('connection.noteKey', { host: connection.host })), log,
        };
      case 'local':
        return {
          kind: 'local', name: connection.host, model: connection.model || null,
          badge: connection.onThisComputer ? t('connection.badgeLocal') : t('connection.badgeAddress'),
          note: withReveal(connection.onThisComputer ? t('connection.noteLocal', { host: connection.host }) : t('connection.noteAddress', { host: connection.host })), log,
        };
    }
  }
}


function useLogExists(vaultPath: string | null, auditCount: number): boolean {
  const [found, setFound] = useState<{ vaultPath: string; exists: boolean } | null>(null);
  useEffect(() => {
    if (!vaultPath) return undefined;
    let current = true;
    void tauriVaultFileExists(vaultPath, SENT_LOG_RELATIVE_PATH).then((exists) => {
      if (current) setFound({ vaultPath, exists });
    });
    return () => {
      current = false;
    };
  }, [vaultPath, auditCount]);
  return found?.vaultPath === vaultPath && found.exists;
}

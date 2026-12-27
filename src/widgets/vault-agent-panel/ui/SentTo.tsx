import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';

import { SENT_LOG_RELATIVE_PATH } from '@/shared/lib/llm-connection/sent-log';
import { tauriVaultFileExists } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import { revealTauriVaultFile } from '@/shared/lib/vault-folder/native-vault/tauri-vault-location';
import { TalkSentence } from '@/shared/ui/agent-dock/talk-head';
import { controlClass } from '@/shared/ui/control-class';

import type { DirectConnection } from '../model/direct-connection';

/** The log of what was sent, once the folder has one. */
export interface SentLog {
  /** Shows the file in Finder, so the conversation stays on screen. */
  open: () => void;
  isRefused: boolean;
}

/** `auditCount` is how many lines this conversation has logged; a change asks again whether the log exists. */
export function useSentLog(vaultPath: string | null, auditCount: number): SentLog | null {
  const exists = useLogExists(vaultPath, auditCount);
  const [isRefused, setRefused] = useState(false);
  if (!vaultPath || !exists) return null;
  return {
    isRefused,
    open: () => {
      setRefused(false);
      void revealTauriVaultFile(vaultPath, SENT_LOG_RELATIVE_PATH).catch(() => setRefused(true));
    },
  };
}

/** Where what the agent reads goes. */
export function useSentTo(connection: DirectConnection): string {
  const t = useTranslations('vaultAgentPanel.connection');
  switch (connection.kind) {
    case 'none':
      return t('noneNote');
    case 'key':
      return t('noteKey', { host: connection.host });
    case 'local':
      return t(connection.onThisComputer ? 'noteLocal' : 'noteAddress', { host: connection.host });
  }
}

export function SentToSentence({ connection, log }: { connection: DirectConnection; log: SentLog | null }) {
  const sentence = useSentTo(connection);
  return <TalkSentence sentence={sentence} action={log && connection.kind !== 'none' ? <SentLogDoor log={log} isBesideSentence /> : null} />;
}

export function SentLogDoor({ log, isBesideSentence = false }: { log: SentLog; isBesideSentence?: boolean }) {
  const t = useTranslations('vaultAgentPanel.connection');
  return (
    <>
      <button
        type="button"
        data-testid="agent-connection-log"
        onClick={log.open}
        className={isBesideSentence
          ? controlClass({ shape: 'link', size: 'sm', tone: 'accent', hoverInk: 'strong', className: 'min-h-0' })
          : controlClass({ shape: 'link', tone: 'muted', className: 'rounded-chip tracking-label hover:text-[color:var(--color-text-secondary)]' })}
      >
        {t(isBesideSentence ? 'log' : 'logShow')}
      </button>
      {log.isRefused ? <span role="status" className="text-label leading-label text-[color:var(--color-text-secondary)]">{isBesideSentence ? ' ' : null}{t('logRevealFailed')}</span> : null}
    </>
  );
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

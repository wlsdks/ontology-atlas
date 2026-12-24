import { useCallback, useEffect, useRef, useState } from 'react';
import {
  secretStatus,
  SECRET_PROVIDERS,
  type SecretProvider,
  type SecretStatus,
} from '@/shared/lib/llm-connection/tauri-secrets';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { jevSecretStatus, type JevSecretStatus } from '@/shared/lib/llm-connection/tauri-jev';
import type { SentLog } from '@/shared/contract/vault';
import { NOTHING_SENT, readSentLog, type SentLogFailure } from '@/shared/lib/llm-connection/sent-log';

/**
 * State for the Agents destination's models tab, owned by the panel so the rows and the sent-log
 * footer see one value after a save. No key lives here, only `stored` and `last4`.
 */
export interface AiConnectionState {
  statuses: Record<SecretProvider, SecretStatus | null>;
  /** Reflect a save or delete result directly, so the screen states the fact immediately with no re-query round trip. */
  applyStatus: (provider: SecretProvider, next: SecretStatus) => void;
  /** The experimental Jev key (a separate Keychain account, never one of the three model vendors). */
  jevStatus: JevSecretStatus | null;
  keysRead: boolean;
  keyReads: Record<SecretProvider, boolean>;
  jevRead: boolean;
  applyJevStatus: (next: JevSecretStatus) => void;
  /** What the folder's log holds; `null` until read, so "nothing sent" never flashes. */
  auditLog: SentLog | null;
  auditError: SentLogFailure | null;
  refreshAudit: () => void;
}

const EMPTY_STATUSES: Record<SecretProvider, SecretStatus | null> = {
  anthropic: null,
  openai: null,
  gemini: null,
};

export function useAiConnection({
  vaultHandle,
}: {
  vaultHandle: FileSystemDirectoryHandle | null;
}): AiConnectionState {
  const [statuses, setStatuses] =
    useState<Record<SecretProvider, SecretStatus | null>>(EMPTY_STATUSES);
  const [jevStatus, setJevStatus] = useState<JevSecretStatus | null>(null);
  const [keyReads, setKeyReads] = useState<Record<SecretProvider, boolean>>({ anthropic: false, openai: false, gemini: false });
  const [jevRead, setJevRead] = useState(false);
  const keysRead = SECRET_PROVIDERS.every((provider) => keyReads[provider]);
  const [auditLog, setAuditLog] = useState<SentLog | null>(null);
  const [auditError, setAuditError] = useState<SentLogFailure | null>(null);
  const [auditNonce, setAuditNonce] = useState(0);
  const statusEpochs = useRef<Partial<Record<SecretProvider, number>>>({});
  const jevEpoch = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const initialEpochs = { ...statusEpochs.current };
    const initialJevEpoch = jevEpoch.current;
    for (const provider of SECRET_PROVIDERS) {
      void (async () => {
        let status: SecretStatus | null = null;
        try {
          status = await secretStatus(provider);
        } catch {
          status = null;
        }
        if (cancelled) return;
        setStatuses((previous) => statusEpochs.current[provider] === initialEpochs[provider]
          ? { ...previous, [provider]: status }
          : previous);
        setKeyReads((previous) => ({ ...previous, [provider]: true }));
      })();
    }
    void (async () => {
      let status: JevSecretStatus | null = null;
      try {
        status = await jevSecretStatus();
      } catch {
        status = null;
      }
      if (cancelled) return;
      setJevStatus((previous) => jevEpoch.current === initialJevEpoch ? status : previous);
      setJevRead(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Native root paths and browser handle identity distinguish same-name vaults.
  const vaultHandleRef = useRef(vaultHandle);
  const vaultKey = vaultHandle ? getTauriVaultRootPath(vaultHandle) ?? vaultHandle : null;

  // Must precede the read effect: effects run in declaration order.
  useEffect(() => {
    vaultHandleRef.current = vaultHandle;
  }, [vaultHandle]);

  useEffect(() => {
    const handle = vaultHandleRef.current;
    if (!handle) {
      setAuditLog(NOTHING_SENT);
      setAuditError(null);
      return undefined;
    }
    let cancelled = false;
    setAuditLog(null);
    setAuditError(null);
    void readSentLog(handle).then((read) => {
      if (cancelled) return;
      if (typeof read === 'string') setAuditError(read);
      else setAuditLog(read);
    });
    return () => {
      cancelled = true;
    };
  }, [vaultKey, auditNonce]);

  const applyStatus = useCallback((provider: SecretProvider, next: SecretStatus) => {
    statusEpochs.current[provider] = (statusEpochs.current[provider] ?? 0) + 1;
    setStatuses((previous) => ({ ...previous, [provider]: next }));
  }, []);

  const applyJevStatus = useCallback((next: JevSecretStatus) => {
    jevEpoch.current++;
    setJevStatus(next);
  }, []);

  const refreshAudit = useCallback(() => setAuditNonce((n) => n + 1), []);

  return {
    statuses,
    applyStatus,
    jevStatus,
    keysRead,
    keyReads,
    jevRead,
    applyJevStatus,
    auditLog,
    auditError,
    refreshAudit,
  };
}

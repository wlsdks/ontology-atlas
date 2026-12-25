import { useCallback, useEffect, useState } from 'react';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { vaultIndexPreference } from '@/shared/lib/preferences/vault-index-preference';
import { onVaultIndexUpdated, vaultIndexStatus, type VaultIndexStatus } from './tauri-vault-index';

/** One read of the index's status: an unread or refused one is never an empty index. */
export type IndexStatusRead = { kind: 'reading' } | { kind: 'failed' } | { kind: 'read'; status: VaultIndexStatus };

const READING: IndexStatusRead = { kind: 'reading' };
const FAILED: IndexStatusRead = { kind: 'failed' };
const readOf = (status: VaultIndexStatus | null): IndexStatusRead => (status ? { kind: 'read', status } : FAILED);

/**
 * A folder's index status: read once when shown and when the switch flips, then taken from each
 * update the app sends for this folder, so nothing asks again while an index is absent or
 * building. `changes` counts the passes that changed what a search finds; `show` takes what
 * a command answered with, `null` for a refusal. With no folder the read covers every folder and no update applies.
 */
export function useVaultIndexStatus(rootPath: string | null, active = true): {
  read: IndexStatusRead;
  changes: number;
  show: (status: VaultIndexStatus | null) => void;
} {
  const indexSwitch = vaultIndexPreference.use();
  const [read, setRead] = useState<IndexStatusRead>(READING);
  const [changes, setChanges] = useState(0);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let heard = false;
    let stop: (() => void) | undefined;
    void onVaultIndexUpdated((update) => {
      if (cancelled || rootPath === null || update.rootPath !== rootPath) return;
      heard = true;
      setRead(readOf(update.status));
      if (update.changed) setChanges((count) => count + 1);
    })
      .catch((error: unknown) => {
        // Without updates the status is read once and stays as read; the app log says why.
        reportWebviewError('unhandledrejection', error);
        return () => undefined;
      })
      .then(async (unlisten) => {
        if (cancelled) return unlisten();
        stop = unlisten;
        // Read only once listening, so an update sent meanwhile is heard; one heard is newer.
        const next = await vaultIndexStatus(rootPath).then(readOf, (error: unknown) => {
          reportWebviewError('unhandledrejection', error);
          return FAILED;
        });
        if (!cancelled && !heard) setRead(next);
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [active, rootPath, indexSwitch]);

  const show = useCallback((status: VaultIndexStatus | null) => setRead(readOf(status)), []);
  return { read: active ? read : READING, changes, show };
}

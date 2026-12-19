import { useCallback, useEffect, useState } from 'react';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import {
  onVaultIndexUpdated,
  vaultIndexPreference,
  vaultIndexStatus,
  type VaultIndexStatus,
} from './tauri-vault-index';

interface StatusRead {
  status: VaultIndexStatus | null;
  /** The last read was refused: `status` is null because nothing is known, not because no index exists. */
  failed: boolean;
}

const UNREAD: StatusRead = { status: null, failed: false };

/**
 * A folder's index status: read once when shown and when the switch flips, then taken from each
 * update the app sends for this folder, so nothing asks again while an index is absent or
 * building. `changes` counts the passes that changed what a search finds; `show` takes a status
 * a command answered with; `refresh` asks again. With no folder the read covers every folder and
 * no update applies. `failed` says the last read was refused, so a screen words that instead of
 * "nothing stored".
 */
export function useVaultIndexStatus(rootPath: string | null, active = true): {
  status: VaultIndexStatus | null;
  failed: boolean;
  changes: number;
  show: (status: VaultIndexStatus | null) => void;
  refresh: () => Promise<void>;
} {
  const indexSwitch = vaultIndexPreference.use();
  const [read, setRead] = useState<StatusRead>(UNREAD);
  const [changes, setChanges] = useState(0);
  const show = useCallback((status: VaultIndexStatus | null) => setRead({ status, failed: false }), []);
  const refresh = useCallback(
    () =>
      vaultIndexStatus(rootPath).then(
        (status) => setRead({ status, failed: false }),
        () => setRead({ status: null, failed: true }),
      ),
    [rootPath],
  );

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let heard = false;
    let stop: (() => void) | undefined;
    void onVaultIndexUpdated((update) => {
      if (cancelled || rootPath === null || update.rootPath !== rootPath) return;
      heard = true;
      setRead({ status: update.status, failed: false });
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
        const next = await vaultIndexStatus(rootPath).then(
          (status): StatusRead => ({ status, failed: false }),
          (): StatusRead => ({ status: null, failed: true }),
        );
        if (!cancelled && !heard) setRead(next);
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [active, rootPath, indexSwitch]);

  return { status: active ? read.status : null, failed: active && read.failed, changes, show, refresh };
}

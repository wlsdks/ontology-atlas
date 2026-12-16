import { useEffect, useState } from 'react';
import {
  onVaultIndexUpdated,
  vaultIndexPreference,
  vaultIndexStatus,
  type VaultIndexStatus,
} from './tauri-vault-index';

/**
 * A folder's index status: read once when shown and when the switch flips, then taken from each
 * update the app sends for this folder, so nothing asks again while an index is absent or
 * building. `changes` counts the passes that changed what a search finds; `show` takes a status
 * a command answered with. With no folder the read covers every folder and no update applies.
 */
export function useVaultIndexStatus(rootPath: string | null, active = true): {
  status: VaultIndexStatus | null;
  changes: number;
  show: (status: VaultIndexStatus | null) => void;
} {
  const indexSwitch = vaultIndexPreference.use();
  const [status, setStatus] = useState<VaultIndexStatus | null>(null);
  const [changes, setChanges] = useState(0);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let heard = false;
    let stop: (() => void) | undefined;
    void onVaultIndexUpdated((update) => {
      if (cancelled || rootPath === null || update.rootPath !== rootPath) return;
      heard = true;
      setStatus(update.status);
      if (update.changed) setChanges((count) => count + 1);
    })
      .catch(() => () => undefined)
      .then(async (unlisten) => {
        if (cancelled) return unlisten();
        stop = unlisten;
        // Read only once listening, so an update sent meanwhile is heard; one heard is newer.
        const next = await vaultIndexStatus(rootPath).catch(() => null);
        if (!cancelled && !heard) setStatus(next);
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [active, rootPath, indexSwitch]);

  return { status: active ? status : null, changes, show: setStatus };
}

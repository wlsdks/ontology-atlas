import { useEffect, useState } from 'react';

import { useLocalVaultState } from '@/entities/vault-session';
import { createVaultFileProjectSourceStore } from '@/shared/lib/project-source/project-source-store';
import { openedProjectOf } from '@/shared/lib/vault-folder/project-vault-dir';

/**
 * Whether the open folder has code the bundled server can read for Build from code: the project
 * the folder sits in as `atlas/` (the root the app hands the server), or a bound code folder.
 * `checking` until the binding file has been read.
 */
export type ConnectedCode = 'connected' | 'none' | 'checking';

export function useConnectedCode(vaultPath: string | null): ConnectedCode {
  const { handle } = useLocalVaultState('handle');
  const inProject = vaultPath !== null && openedProjectOf(vaultPath) !== null;
  const [bound, setBound] = useState<{ handle: FileSystemDirectoryHandle; value: boolean } | null>(null);

  useEffect(() => {
    if (!handle || inProject) return;
    let cancelled = false;
    void createVaultFileProjectSourceStore(handle).read().then(
      (result) => { if (!cancelled) setBound({ handle, value: result.status === 'ok' && result.bindings.length > 0 }); },
      () => { if (!cancelled) setBound({ handle, value: false }); },
    );
    return () => { cancelled = true; };
  }, [handle, inProject]);

  if (!vaultPath) return 'none';
  if (inProject) return 'connected';
  if (!handle) return 'none';
  if (bound?.handle !== handle) return 'checking';
  return bound.value ? 'connected' : 'none';
}

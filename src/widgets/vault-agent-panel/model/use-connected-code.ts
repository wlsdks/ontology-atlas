import { useEffect, useState } from 'react';

import { useLocalVaultState } from '@/entities/vault-session';
import { segmentsBelow } from '@/features/acp-session';
import { useGitLook } from '@/shared/lib/open-vault/git-look';
import type { ProjectSourceBindings } from '@/shared/lib/project-source/project-source-protocol';
import { createVaultFileProjectSourceStore } from '@/shared/lib/project-source/project-source-store';
import { openedProjectOf } from '@/shared/lib/vault-folder/project-vault-dir';

/**
 * Whether the bundled server can read the code of the open folder for Build from code. `connected`:
 * the map stands in the project the person opened, or in the connected repository, which the server
 * finds from the map by Git. `out-of-reach`: code is connected where the server does not look, or
 * the record of it cannot be read, so there is neither a build nor a connection to offer.
 * `checking` until the record has been read.
 */
export type ConnectedCode = 'connected' | 'out-of-reach' | 'none' | 'checking';

function reachOf(sources: ProjectSourceBindings, vaultPath: string): ConnectedCode {
  if (sources.status !== 'ok' && sources.status !== 'missing') return 'out-of-reach';
  if (sources.bindings.length === 0) return 'none';
  const standsIn = sources.bindings.some(({ kind, rootPath }) => kind === 'git' && segmentsBelow(rootPath, vaultPath) !== null);
  return standsIn ? 'connected' : 'out-of-reach';
}

export function useConnectedCode(vaultPath: string | null): ConnectedCode {
  const { handle } = useLocalVaultState('handle');
  const inProject = vaultPath !== null && openedProjectOf(vaultPath) !== null;
  // Connecting code raises it, so the last answer stands only until the next is read.
  const look = useGitLook();
  const [read, setRead] = useState<{ handle: FileSystemDirectoryHandle; vaultPath: string; code: ConnectedCode } | null>(null);

  useEffect(() => {
    if (!handle || !vaultPath || inProject) return;
    let cancelled = false;
    const settle = (code: ConnectedCode) => { if (!cancelled) setRead({ handle, vaultPath, code }); };
    void createVaultFileProjectSourceStore(handle).read().then(
      (sources) => settle(reachOf(sources, vaultPath)),
      () => settle('out-of-reach'),
    );
    return () => { cancelled = true; };
  }, [handle, inProject, look, vaultPath]);

  if (!vaultPath) return 'none';
  if (inProject) return 'connected';
  if (!handle) return 'none';
  return read?.handle === handle && read.vaultPath === vaultPath ? read.code : 'checking';
}

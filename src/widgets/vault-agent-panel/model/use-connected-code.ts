import { useEffect, useState } from 'react';

import { useGitLook } from '@/shared/lib/open-vault/git-look';
import { readCodeReach } from '@/shared/lib/open-vault/tauri-open-vault-tree-facts';
import type { ConnectedCode } from '@/shared/lib/open-vault/tree-facts-protocol';
import { noteOpenedProject } from '@/shared/lib/vault-folder/project-vault-dir';

import { noteFinalizeOnDisk } from './build-unfinished';

/**
 * Whether the bundled server can read the code of the open folder for Build from code, as Rust
 * answers it; `unknown` until it has. Connecting code raises `look`, so the last answer stands only
 * until the next, which also says anew which project the person opened and when the map was last
 * finalized, by whichever agent.
 */
export function useConnectedCode(vaultPath: string | null): ConnectedCode {
  const look = useGitLook();
  const [read, setRead] = useState<{ vaultPath: string; code: ConnectedCode } | null>(null);

  useEffect(() => {
    if (!vaultPath) return;
    let cancelled = false;
    void readCodeReach(vaultPath).then(
      ({ projectRoot, code, finalizedAt }) => {
        if (cancelled) return;
        noteOpenedProject(vaultPath, projectRoot);
        noteFinalizeOnDisk(vaultPath, finalizedAt);
        setRead({ vaultPath, code });
      },
      () => { if (!cancelled) setRead({ vaultPath, code: 'unknown' }); },
    );
    return () => { cancelled = true; };
  }, [look, vaultPath]);

  return read !== null && read.vaultPath === vaultPath ? read.code : 'unknown';
}

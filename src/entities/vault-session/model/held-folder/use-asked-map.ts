import { useMemo } from 'react';

import { useGitLook } from '@/shared/lib/open-vault/git-look';

import { useLocalVaultState } from '../vault-provider/LocalVaultProvider';
import { heldFolderOf } from './held-open';

/** The map the window holds, as an operation of Rust asks for it; `null` while no folder is held. */
export function useAskedMap() {
  const { manifest } = useLocalVaultState('manifest');
  const look = useGitLook();
  const { openId, revision } = heldFolderOf(manifest)?.identity ?? { openId: null, revision: 0 };
  return useMemo(() => (openId === null ? null : { openId, revision, look }), [openId, revision, look]);
}

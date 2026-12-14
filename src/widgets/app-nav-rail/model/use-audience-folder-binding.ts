import { useLayoutEffect } from 'react';

import { useLocalVaultState } from '@/entities/vault-session';
import { bindAudienceFolder } from '@/shared/lib/preferences/audience-preference';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

/**
 * Points the view mode at the open folder's absolute path. The rail lives as long as the shell and
 * carries the folder's identity, so it binds; before paint, so the map never draws a frame in the
 * previous folder's mode. A folder with no path (a browser's) uses the unkeyed value.
 */
export function useAudienceFolderBinding(): void {
  const { handle } = useLocalVaultState('handle');
  const rootPath = (handle && getTauriVaultRootPath(handle)) || null;
  useLayoutEffect(() => {
    bindAudienceFolder(rootPath);
  }, [rootPath]);
}

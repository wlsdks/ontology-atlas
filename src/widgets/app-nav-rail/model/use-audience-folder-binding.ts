import { useLayoutEffect } from 'react';

import { useLocalVaultState } from '@/entities/vault-session';
import { bindAudienceFolder, bindAudienceMemory } from '@/shared/lib/preferences/audience-preference';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

/** The example opens in the plain view: it is the first map a person without a folder reads. */
const EXAMPLE_STARTS_PLAIN = true;

/**
 * Points the view mode at the open folder's absolute path. The rail lives as long as the shell and
 * carries the folder's identity, so it binds; before paint, so the map never draws a frame in the
 * previous folder's mode. A folder with no path (a browser's) uses the unkeyed value; the example's
 * value lives in memory only, from General.
 */
export function useAudienceFolderBinding(): void {
  const { example, handle } = useLocalVaultState('example', 'handle');
  const rootPath = (handle && getTauriVaultRootPath(handle)) || null;
  useLayoutEffect(() => {
    if (example) bindAudienceMemory(EXAMPLE_STARTS_PLAIN);
    else bindAudienceFolder(rootPath);
  }, [example, rootPath]);
}

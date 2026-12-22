import { useCallback, useEffect, useState } from 'react';

import { todayStamp } from '@/shared/lib/organization/today-stamp';
import { nativeOrganizationOverview } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/**
 * The sources of the folder no agent has read yet, read when the folder opens, changes
 * (`folderStamp`) or on `readNow`; `null` until the first answer. A read that fails answers none, so
 * a stage still offers its ways in.
 */
export function useWaitingSources(rootPath: string | null, folderStamp: unknown) {
  const [read, setRead] = useState<{ rootPath: string; sources: readonly string[] } | null>(null);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (!rootPath) return;
    let live = true;
    void nativeOrganizationOverview(rootPath, todayStamp()).then(
      (overview) => overview?.sourcesUnread ?? [],
      () => [],
    ).then((sources) => {
      if (live) setRead({ rootPath, sources });
    });
    return () => {
      live = false;
    };
  }, [asked, folderStamp, rootPath]);
  const readNow = useCallback(async () => setAsked((count) => count + 1), []);
  return { waiting: rootPath === null ? [] : read?.rootPath === rootPath ? read.sources : null, readNow };
}

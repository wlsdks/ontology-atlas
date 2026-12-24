import { useCallback, useEffect, useState } from 'react';

import { citedSources } from '@/shared/lib/organization/cited-sources';
import { todayStamp } from '@/shared/lib/organization/today-stamp';
import { nativeOrganizationOverview } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

const NONE_CITED: ReadonlySet<string> = new Set();

/**
 * The sources of the folder no agent has read yet, read when the folder opens, changes
 * (`folderStamp`) or on `readNow`; `null` until the first answer. A read that fails answers none, so
 * a stage still offers its ways in. `cited` are those a claim already rests on.
 */
export function useWaitingSources(rootPath: string | null, folderStamp: unknown) {
  const [read, setRead] = useState<{ rootPath: string; sources: readonly string[]; cited: ReadonlySet<string> } | null>(null);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (!rootPath) return;
    let live = true;
    void nativeOrganizationOverview(rootPath, todayStamp()).then(
      (overview) => overview,
      () => null,
    ).then((overview) => {
      if (live) setRead({ rootPath, sources: overview?.sourcesUnread ?? [], cited: citedSources(overview) });
    });
    return () => {
      live = false;
    };
  }, [asked, folderStamp, rootPath]);
  const readNow = useCallback(async () => setAsked((count) => count + 1), []);
  const current = read?.rootPath === rootPath ? read : null;
  return { waiting: rootPath === null ? [] : current?.sources ?? null, cited: current?.cited ?? NONE_CITED, readNow };
}

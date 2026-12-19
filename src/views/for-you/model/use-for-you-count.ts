import { useEffect, useState } from 'react';

import { readForYouRowCount } from '@/shared/lib/vault-folder/native-vault/tauri-for-you';

import { useAskRows } from './use-for-you-sources';

/**
 * The rail's count before Harness adds its proposals: the Atlas asks open in this folder's docks,
 * and the documents' rows from the counts-only read (no row text crosses the bridge). The read
 * runs in an effect, after the first paint, and again only when `folderStamp` (the folder's
 * fingerprint) or `refreshKey` (agent turns that ended) changes. Claude Code sessions are left out:
 * their list is read only while For you is visible.
 */
export function useForYouCount(rootPath: string | null, folderStamp: unknown, refreshKey: string): number {
  const asks = useAskRows(rootPath).length;
  const [count, setCount] = useState<{ rootPath: string; value: number } | null>(null);
  useEffect(() => {
    if (!rootPath) return;
    let current = true;
    void readForYouRowCount(rootPath)
      .catch(() => null)
      .then((value) => {
        if (current) setCount({ rootPath, value: value ?? 0 });
      });
    return () => {
      current = false;
    };
  }, [rootPath, folderStamp, refreshKey]);
  return asks + (count && count.rootPath === rootPath ? count.value : 0);
}

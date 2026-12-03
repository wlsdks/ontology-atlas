import { useEffect, useState } from 'react';

import { nativeRecordedUnknownCounts } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

/**
 * The rail's count of rows for a person, from the counts-only read (no row text crosses the
 * bridge). Read in an effect, so after the first paint, and again only when `folderStamp` (the
 * folder's fingerprint) or `unknownsTurnEnds` (Unknowns turns that ended) changes.
 */
export function useForYouCount(rootPath: string | null, folderStamp: unknown, unknownsTurnEnds: string): number {
  const [count, setCount] = useState<{ rootPath: string; value: number } | null>(null);
  useEffect(() => {
    if (!rootPath) return;
    let current = true;
    void nativeRecordedUnknownCounts(rootPath)
      .catch(() => null)
      .then((counts) => {
        if (current) setCount({ rootPath, value: counts?.forYou ?? 0 });
      });
    return () => {
      current = false;
    };
  }, [rootPath, folderStamp, unknownsTurnEnds]);
  return count && count.rootPath === rootPath ? count.value : 0;
}

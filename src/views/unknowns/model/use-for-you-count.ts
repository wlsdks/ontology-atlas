import { useEffect, useState } from 'react';

import { nativeRecordedUnknowns } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import { figureCounts } from './unknown-figures';

/**
 * The rail's count of rows for a person. Read in an effect, so after the first paint, and again only
 * when `folderStamp` (the folder's fingerprint) or `settleEnds` (settle turns that ended) changes.
 */
export function useForYouCount(rootPath: string | null, folderStamp: unknown, settleEnds: string): number {
  const [count, setCount] = useState<{ rootPath: string; value: number } | null>(null);
  useEffect(() => {
    if (!rootPath) return;
    let current = true;
    void nativeRecordedUnknowns(rootPath)
      .catch(() => null)
      .then((answer) => {
        if (current) setCount({ rootPath, value: answer ? figureCounts(answer.rows).forYou : 0 });
      });
    return () => {
      current = false;
    };
  }, [rootPath, folderStamp, settleEnds]);
  return count && count.rootPath === rootPath ? count.value : 0;
}

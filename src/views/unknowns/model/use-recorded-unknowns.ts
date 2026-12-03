import { useCallback, useEffect, useState } from 'react';

import {
  nativeRecordedUnknowns,
  type RecordedUnknowns,
} from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

/** An installed app's folder answers through the native reader; anything else records nothing. */
const NOTHING_RECORDED: RecordedUnknowns = { rows: [], documentsRead: 0, documentsUnreadable: 0 };

/**
 * The open folder's unknowns, read again whenever `folderStamp` changes: the manifest the vault
 * rebuilds only when the folder's fingerprint moves. A re-read keeps the last answer on screen, so
 * only the first read of a folder waits.
 */
export function useRecordedUnknowns(rootPath: string | null, folderStamp: unknown) {
  const [read, setRead] = useState<{ rootPath: string; answer: RecordedUnknowns } | null>(null);

  const readNow = useCallback(async (): Promise<RecordedUnknowns | null> => {
    if (!rootPath) return null;
    const answer = (await nativeRecordedUnknowns(rootPath).catch(() => null)) ?? NOTHING_RECORDED;
    setRead({ rootPath, answer });
    return answer;
  }, [rootPath]);

  useEffect(() => {
    if (!rootPath) return;
    let current = true;
    void nativeRecordedUnknowns(rootPath)
      .catch(() => null)
      .then((answer) => {
        if (current) setRead({ rootPath, answer: answer ?? NOTHING_RECORDED });
      });
    return () => {
      current = false;
    };
  }, [rootPath, folderStamp]);

  const answer = read && read.rootPath === rootPath ? read.answer : null;
  return { answer, readNow };
}

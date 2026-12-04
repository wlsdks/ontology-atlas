import { useCallback, useEffect, useRef, useState } from 'react';

import {
  nativeRecordedUnknowns,
  type RecordedUnknowns,
} from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

/** An installed app's folder answers through the native reader; anything else records nothing. */
const NOTHING_RECORDED: RecordedUnknowns = { rows: [], documentsRead: 0, documentsUnreadable: 0 };

/**
 * The open folder's unknowns, read again whenever `folderStamp` changes: the manifest the vault
 * rebuilds only when the folder's fingerprint moves. A re-read keeps the last answer on screen, so
 * only the first read of a folder waits. A read that fails is `failed`, never an empty answer: the
 * screen must not say a folder records nothing when it could not be read.
 *
 * `readNow` answers `null`, and changes nothing, when another folder opened while it read: a turn
 * that ends after a switch holds the old folder's `readNow`.
 */
export function useRecordedUnknowns(rootPath: string | null, folderStamp: unknown) {
  const [read, setRead] = useState<{ rootPath: string; answer: RecordedUnknowns | null } | null>(null);
  const openRootRef = useRef(rootPath);
  useEffect(() => {
    openRootRef.current = rootPath;
  }, [rootPath]);

  const readNow = useCallback(async (): Promise<RecordedUnknowns | null> => {
    if (!rootPath) return null;
    const answer = await nativeRecordedUnknowns(rootPath).then((recorded) => recorded ?? NOTHING_RECORDED, () => null);
    if (openRootRef.current !== rootPath) return null;
    setRead((last) => (answer === null && last?.rootPath === rootPath && last.answer ? last : { rootPath, answer }));
    return answer;
  }, [rootPath]);

  useEffect(() => {
    if (!rootPath) return;
    let current = true;
    void nativeRecordedUnknowns(rootPath)
      .then((recorded) => recorded ?? NOTHING_RECORDED, () => null)
      .then((answer) => {
        if (!current) return;
        setRead((last) => (answer === null && last?.rootPath === rootPath && last.answer ? last : { rootPath, answer }));
      });
    return () => {
      current = false;
    };
  }, [rootPath, folderStamp]);

  const shown = read && read.rootPath === rootPath ? read : null;
  return { answer: shown?.answer ?? null, failed: shown !== null && shown.answer === null, readNow };
}

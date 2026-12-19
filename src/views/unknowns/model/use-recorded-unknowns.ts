import { useCallback, useEffect, useRef, useState } from 'react';

import {
  nativeRecordedUnknowns,
  type RecordedUnknowns,
} from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

/** An installed app's folder answers through the native reader; anything else records nothing. */
const NOTHING_RECORDED: RecordedUnknowns = { rows: [], documentsRead: 0, documentsUnreadable: 0 };

/** A failed read answers `null`; its error names a native command, which is not for the person. */
const readRecorded = (rootPath: string): Promise<RecordedUnknowns | null> =>
  nativeRecordedUnknowns(rootPath).then(
    (recorded) => recorded ?? NOTHING_RECORDED,
    () => null,
  );

/**
 * The open folder's unknowns, read again whenever `folderStamp` changes: the manifest the vault
 * rebuilds only when the folder's fingerprint moves. A re-read keeps the last answer on screen, so
 * only the first read of a folder waits. A read that fails is `failed`, never an empty answer: the
 * screen must not say a folder records nothing when it could not be read.
 *
 * `readNow` answers `null`, and changes nothing, when another folder opened while it read: a turn
 * that ends after a switch holds the old folder's `readNow`. While `live` is false the stamp is
 * not followed; turning live again reads only if the folder or its stamp moved since the last read.
 */
export function useRecordedUnknowns(rootPath: string | null, folderStamp: unknown, live = true) {
  const [read, setRead] = useState<{ rootPath: string; answer: RecordedUnknowns | null } | null>(null);
  // A failed re-read keeps the answer already on screen.
  const settle = useCallback((path: string, answer: RecordedUnknowns | null) => {
    setRead((last) => (answer === null && last?.rootPath === path && last.answer ? last : { rootPath: path, answer }));
  }, []);
  const openRootRef = useRef(rootPath);
  useEffect(() => {
    openRootRef.current = rootPath;
  }, [rootPath]);

  const readNow = useCallback(async (): Promise<RecordedUnknowns | null> => {
    if (!rootPath) return null;
    const answer = await readRecorded(rootPath);
    if (openRootRef.current !== rootPath) return null;
    settle(rootPath, answer);
    return answer;
  }, [rootPath, settle]);

  const readForRef = useRef<{ rootPath: string; folderStamp: unknown } | null>(null);
  useEffect(() => {
    if (!rootPath || !live) return;
    const last = readForRef.current;
    if (last && last.rootPath === rootPath && last.folderStamp === folderStamp) return;
    let current = true;
    void readRecorded(rootPath).then((answer) => {
      if (!current) return;
      readForRef.current = { rootPath, folderStamp };
      settle(rootPath, answer);
    });
    return () => {
      current = false;
    };
  }, [rootPath, folderStamp, live, settle]);

  const shown = read && read.rootPath === rootPath ? read : null;
  const failed = shown !== null && shown.answer === null;
  return { answer: shown?.answer ?? null, failed, readNow };
}

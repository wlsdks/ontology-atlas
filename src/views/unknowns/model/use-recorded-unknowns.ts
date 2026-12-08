import { useCallback, useEffect, useRef, useState } from 'react';

import {
  nativeRecordedUnknowns,
  type RecordedUnknowns,
} from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

/** An installed app's folder answers through the native reader; anything else records nothing. */
const NOTHING_RECORDED: RecordedUnknowns = { rows: [], documentsRead: 0, documentsUnreadable: 0 };

type Outcome = { answer: RecordedUnknowns } | { answer: null; reason: string };

const readRecorded = (rootPath: string): Promise<Outcome> =>
  nativeRecordedUnknowns(rootPath).then(
    (recorded) => ({ answer: recorded ?? NOTHING_RECORDED }),
    (error: unknown) => ({ answer: null, reason: error instanceof Error ? error.message : String(error) }),
  );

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
  const [read, setRead] = useState<{ rootPath: string; answer: RecordedUnknowns | null; reason: string | null } | null>(null);
  // A failed re-read keeps the answer already on screen.
  const settle = useCallback((path: string, outcome: Outcome) => {
    setRead((last) => (outcome.answer === null && last?.rootPath === path && last.answer ? last : { rootPath: path, answer: outcome.answer, reason: 'reason' in outcome ? outcome.reason : null }));
  }, []);
  const openRootRef = useRef(rootPath);
  useEffect(() => {
    openRootRef.current = rootPath;
  }, [rootPath]);

  const readNow = useCallback(async (): Promise<RecordedUnknowns | null> => {
    if (!rootPath) return null;
    const outcome = await readRecorded(rootPath);
    if (openRootRef.current !== rootPath) return null;
    settle(rootPath, outcome);
    return outcome.answer;
  }, [rootPath, settle]);

  useEffect(() => {
    if (!rootPath) return;
    let current = true;
    void readRecorded(rootPath).then((outcome) => {
      if (current) settle(rootPath, outcome);
    });
    return () => {
      current = false;
    };
  }, [rootPath, folderStamp, settle]);

  const shown = read && read.rootPath === rootPath ? read : null;
  const failed = shown !== null && shown.answer === null;
  return { answer: shown?.answer ?? null, failed, failedReason: failed ? shown.reason : null, readNow };
}

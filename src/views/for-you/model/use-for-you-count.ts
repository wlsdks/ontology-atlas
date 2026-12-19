import { useEffect, useMemo, useState } from 'react';

import { useVaultSessionIdentityScope } from '@/entities/vault-session';
import { isTurnActive, turnScreen, useWorkRunSnapshot } from '@/features/work-run';
import { readForYouRowCount } from '@/shared/lib/vault-folder/native-vault/tauri-for-you';

import { useAskRows } from './use-for-you-sources';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

/**
 * The rail's count before Harness adds its proposals: the Atlas asks open in this folder's docks,
 * and the documents' rows from the counts-only read (no row text crosses the bridge). The read
 * runs in an effect, after the first paint, and again only when `folderStamp` (the folder's
 * fingerprint) changes or one of the folder's Unverified turns ends. Claude Code sessions are left
 * out: their list is read only while For you is visible.
 */
export function useForYouCount(rootPath: string | null, folderStamp: unknown): number {
  const asks = useAskRows(rootPath).length;
  const folder = useVaultSessionIdentityScope();
  const snapshot = useWorkRunSnapshot();
  const turnEnds = useMemo(() => {
    const ended: number[] = [];
    for (const entry of snapshot.runs.values()) {
      if (entry.kind === 'turn' && entry.run.folder === folder && turnScreen(entry.run) === 'unverified' && !isTurnActive(entry.run)) ended.push(entry.run.id);
    }
    return ended.join(',');
  }, [folder, snapshot]);
  const [count, setCount] = useState<{ rootPath: string; value: number } | null>(null);
  useEffect(() => {
    if (!rootPath) return;
    let current = true;
    void readForYouRowCount(rootPath).then(
      (value) => {
        if (current) setCount({ rootPath, value: value ?? 0 });
      },
      // Unread, the badge counts the asks alone, as before the first read; For you says the read failed.
      (error: unknown) => reportWebviewError('unhandledrejection', error),
    );
    return () => {
      current = false;
    };
  }, [rootPath, folderStamp, turnEnds]);
  return asks + (count && count.rootPath === rootPath ? count.value : 0);
}

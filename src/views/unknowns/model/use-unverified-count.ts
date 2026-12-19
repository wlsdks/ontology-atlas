import { useEffect, useMemo, useState } from 'react';

import { useLocalVaultState, useVaultSessionIdentityScope } from '@/entities/vault-session';
import { isTurnActive, turnScreen, useWorkRunSnapshot } from '@/features/work-run';
import { nativeRecordedUnknownCounts } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import { useExampleUnknowns } from './example/use-example-unknowns';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

/**
 * How many lines the open folder's documents mark as not verified, for Review's Unverified tab. An
 * installed app's folder answers from the counts-only read (no row text crosses the bridge), read
 * after the first paint and again when the folder's fingerprint moves or one of its Unverified turns
 * ends; the example from its bundled documents. `null` until read.
 */
export function useUnverifiedCount(): number | null {
  const vault = useLocalVaultState('handle', 'manifest', 'example', 'fileHandles');
  const folder = useVaultSessionIdentityScope();
  const snapshot = useWorkRunSnapshot();
  const rootPath = !vault.example && vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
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
    void nativeRecordedUnknownCounts(rootPath).then(
      (counts) => {
        if (current && counts) setCount({ rootPath, value: counts.unread + counts.needsRun + counts.forYou });
      },
      // Unread, the tab keeps the count it had; Unverified itself says the read failed.
      (error: unknown) => reportWebviewError('unhandledrejection', error),
    );
    return () => {
      current = false;
    };
  }, [rootPath, vault.manifest, turnEnds]);
  const example = useExampleUnknowns(vault.example ? vault.fileHandles : null);
  if (vault.example) return example ? example.rows.length : null;
  return count && count.rootPath === rootPath ? count.value : null;
}

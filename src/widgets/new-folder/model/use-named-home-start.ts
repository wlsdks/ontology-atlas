import { useCallback, useState } from 'react';

import { CURRENT_LOCAL_FS_HANDLE_ID, type LocalFsHandleRecord } from '@/entities/local-fs-handle';
import type { CreationReport, VaultOpenOptions, VaultOpenResult } from '@/entities/vault-session';
import { codedFailure, failureCodeOf } from '@/shared/lib/failures/failure-code';
import { ensureTauriChildDirectory, listTauriDirectoryNames } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import { createTauriVaultHandle } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';
import { ensureDefaultVaultParentDir } from '@/shared/lib/vault-folder/native-vault/tauri-vault-location';
import type { StarterShape } from '@/shared/lib/vault-folder/folder-contents';

import { HOME_PARENT_LABEL, uniqueFolderName } from './folder-name';

interface NamedHomeStartVault {
  openRecent: (record: LocalFsHandleRecord, options?: VaultOpenOptions) => Promise<VaultOpenResult>;
}

/**
 * Creates `~/Ontology Atlas/<name>` under the name the person typed, numbered when taken, and
 * opens it with the chosen starter inside the open: the shell unmounts the door as the open
 * begins, so later outcomes go through `report`. `actionError` is a failure code, never English.
 */
export function useNamedHomeStart(
  vault: NamedHomeStartVault,
  starterLocale: string,
  report: CreationReport & { created?: (displayPath: string) => void } = {},
) {
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const { created, starterFailed } = report;

  const start = useCallback(async (shape: StarterShape, name: string) => {
    setActionError(null);
    setBusy(true);
    try {
      const parentDir = await ensureDefaultVaultParentDir();
      if (!parentDir) throw codedFailure('app-required');
      const dirName = uniqueFolderName(await listTauriDirectoryNames(parentDir), name.trim());
      await ensureTauriChildDirectory(parentDir, dirName);
      const handle = createTauriVaultHandle(`${parentDir}/${dirName}`);
      const now = Date.now();
      const result = await vault.openRecent(
        { id: CURRENT_LOCAL_FS_HANDLE_ID, handle, name: handle.name, createdAt: now, lastAccessedAt: now },
        { starter: { locale: starterLocale, shape } },
      );
      if (!result.opened) return;
      if (result.starterError !== null) {
        if (starterFailed) starterFailed(result.starterError);
        else setActionError(failureCodeOf(result.starterError) ?? '');
        return;
      }
      created?.(`${HOME_PARENT_LABEL}/${dirName}`);
    } catch (error) {
      setActionError(failureCodeOf(error) ?? '');
    } finally {
      setBusy(false);
    }
  }, [vault, starterLocale, created, starterFailed]);

  return { start, busy, actionError };
}

import { tauriVaultPathExists } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import { isMissingFolderError } from './classify-vault-access-error';

/** Whether a folder stands at `path` now; `null` where that cannot be told, as of one Atlas may not read. */
export async function folderStandsAt(path: string): Promise<boolean | null> {
  try {
    return await tauriVaultPathExists(path, 'directory');
  } catch (error) {
    return isMissingFolderError(error) ? false : null;
  }
}

/** Whether no folder stands at the path of `handle` now. Any other trouble reaching it is not that. */
export async function folderIsGone(handle: FileSystemDirectoryHandle): Promise<boolean> {
  const rootPath = getTauriVaultRootPath(handle);
  return rootPath !== undefined && rootPath !== null && (await folderStandsAt(rootPath)) === false;
}

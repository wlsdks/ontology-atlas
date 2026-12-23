import { tauriVaultPathExists } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import { isMissingFolderError } from './classify-vault-access-error';

/** Whether no folder stands at the path of `handle` now. Any other trouble reaching it is not that. */
export async function folderIsGone(handle: FileSystemDirectoryHandle): Promise<boolean> {
  const rootPath = getTauriVaultRootPath(handle);
  if (!rootPath) return false;
  try {
    return !(await tauriVaultPathExists(rootPath, 'directory'));
  } catch (error) {
    return isMissingFolderError(error);
  }
}

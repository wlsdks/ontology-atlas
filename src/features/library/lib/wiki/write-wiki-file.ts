import { editorHoldsText } from '@/entities/docs-vault';
import { createFile, removeFile, replaceFile } from '@/shared/lib/vault-folder/checked-save';
import { ChangedOnDiskError } from '@/shared/lib/vault-folder/native-vault/changed-on-disk';
import { createTauriVaultTextFile } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import { folderNameOnDisk, getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { WIKI_DIR } from '@/shared/lib/library/wiki-page-schema';

async function folderOf(vault: FileSystemDirectoryHandle, relPath: string, create: boolean) {
  const parts = relPath.split('/').filter(Boolean);
  const name = parts.pop();
  if (!name) throw new Error('a file needs a name');
  let folder = vault;
  for (const part of parts) folder = await folder.getDirectoryHandle(part, { create });
  return { folder, name };
}

/**
 * Removes a file the app just wrote (a toast's undo), only while it still holds `written`: words a
 * person or an agent put into it since stay, and so do words the document editor has not saved into
 * it yet, refused the same way. Folders created on the way stay too.
 */
export async function deleteWikiFile(vault: FileSystemDirectoryHandle, relPath: string, written: string): Promise<void> {
  if (editorHoldsText(folderNameOnDisk(vault), relPath)) {
    throw new ChangedOnDiskError(relPath, Number.NaN, Number.NaN, `${relPath} has unsaved text in the editor`);
  }
  const { folder, name } = await folderOf(vault, relPath, false);
  await removeFile(folder, name, { text: written });
}

/** Puts `text` in place of the page that holds `over`, whole; a partial write tears a page. */
export async function replaceWikiFile(vault: FileSystemDirectoryHandle, relPath: string, text: string, over: string): Promise<void> {
  const { folder, name } = await folderOf(vault, relPath, false);
  await replaceFile(await folder.getFileHandle(name), text, { text: over });
}

/** Keeps `text` at a path of its own, creating folders on the way; a file already there is refused. */
export async function keepCopy(vault: FileSystemDirectoryHandle, relPath: string, text: string): Promise<void> {
  const { folder, name } = await folderOf(vault, relPath, true);
  await createFile(folder, name, text);
}

/**
 * Makes a new wiki page with the app's exclusive creation, which no other writer can come between;
 * `false` when the name is taken, which is left as it is.
 */
export async function createWikiFile(vault: FileSystemDirectoryHandle, relPath: string, text: string): Promise<boolean> {
  const rootPath = getTauriVaultRootPath(vault);
  if (!rootPath) throw new Error('Exclusive answer filing requires the installed app.');
  const parts = relPath.split('/');
  const fileName = parts.pop();
  if (!fileName?.endsWith('.md') || parts[0] !== WIKI_DIR || parts.some((part) => !part || part === '.' || part === '..') || /[\\\0]/.test(relPath)) {
    throw new Error('A new wiki page needs a vault-relative Markdown path.');
  }
  await folderOf(vault, relPath, true);
  return createTauriVaultTextFile(rootPath, relPath, text);
}

import { editorHoldsText } from '@/entities/docs-vault';
import { createFile, removeFile, versionOf, type SeenVersion } from '@/shared/lib/vault-folder/checked-save';
import { ChangedOnDiskError } from '@/shared/lib/vault-folder/native-vault/changed-on-disk';
import { folderNameOnDisk } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { isNotFoundError } from '@/shared/lib/vault-folder/not-found';

const SOURCES_DIR = 'sources';

/** A file a press wrote: its path in the folder and exactly what it wrote there. */
export interface WrittenFile {
  path: string;
  text: string;
}

interface CopiedDocuments {
  /** The copies made; a document already held under its name with the same words is not among them. */
  made: WrittenFile[];
  /** Documents that are no UTF-8 text or are gone from the folder: no copy was made. */
  unread: string[];
}

async function placeOf(root: FileSystemDirectoryHandle, path: string, create: boolean) {
  const parts = path.split('/').filter(Boolean);
  const name = parts.pop();
  if (!name) throw new Error('a file needs a name');
  let folder = root;
  for (const part of parts) folder = await folder.getDirectoryHandle(part, { create });
  return { folder, name };
}

/** The file at a path of the folder; throws `NotFoundError` when it is not there. */
export async function fileAt(root: FileSystemDirectoryHandle, path: string): Promise<FileSystemFileHandle> {
  const { folder, name } = await placeOf(root, path, false);
  return folder.getFileHandle(name);
}

/** The version of the file at `path` now; `null` while none is there. */
export async function seenAt(root: FileSystemDirectoryHandle, path: string): Promise<SeenVersion | null> {
  try {
    return await versionOf(await (await fileAt(root, path)).getFile());
  } catch (error) {
    if (isNotFoundError(error)) return null;
    throw error;
  }
}

/** What the file holds; `null` when it is no UTF-8 text or is not there. */
async function textOf(root: FileSystemDirectoryHandle, path: string): Promise<string | null> {
  const seen = await seenAt(root, path);
  return seen && 'text' in seen ? seen.text : null;
}

/** `notes/a.md`, then `notes/a (2).md`: the names a copy may take when another file holds the first. */
function numbered(path: string, turn: number): string {
  return turn === 1 ? path : path.replace(/(\.[^./]+)?$/u, (extension) => ` (${turn})${extension}`);
}

/**
 * Copies documents of the folder into its `sources/`, each keeping the folder it lies in, and leaves
 * the originals. Nothing is written over: a name held by other words gets a number, and one that
 * already holds the same words is left as the copy. A failure takes back what was copied, then throws.
 */
export async function copyIntoSources(
  root: FileSystemDirectoryHandle,
  paths: readonly string[],
  onFileWritten?: (path: string) => void,
): Promise<CopiedDocuments> {
  const made: WrittenFile[] = [];
  const unread: string[] = [];
  try {
    for (const path of paths) {
      const text = await textOf(root, path);
      if (text === null) unread.push(path);
      else await copyOne(root, `${SOURCES_DIR}/${path}`, text, (file) => {
        made.push(file);
        onFileWritten?.(file.path);
      });
    }
  } catch (error) {
    // eslint-disable-next-line no-restricted-syntax -- the copy that failed is the failure told; one more of the same disk adds nothing
    await takeBack(root, made).catch(() => undefined);
    throw error;
  }
  return { made, unread };
}

async function copyOne(root: FileSystemDirectoryHandle, target: string, text: string, wrote: (file: WrittenFile) => void): Promise<void> {
  for (let turn = 1; ; turn += 1) {
    const path = numbered(target, turn);
    const { folder, name } = await placeOf(root, path, true);
    try {
      await createFile(folder, name, text);
      wrote({ path, text });
      return;
    } catch (error) {
      if (!(error instanceof ChangedOnDiskError)) throw error;
      if ((await textOf(root, path)) === text) return;
    }
  }
}

/**
 * Removes files a press wrote, each only while it still holds what was written; answers the paths
 * that changed since, or hold text the editor has not saved, and stay. One already gone is no failure. The folders they lay in stay.
 */
export async function takeBack(root: FileSystemDirectoryHandle, written: readonly WrittenFile[]): Promise<string[]> {
  const kept: string[] = [];
  for (const { path, text } of written) {
    if (editorHoldsText(folderNameOnDisk(root), path)) {
      kept.push(path);
      continue;
    }
    try {
      const { folder, name } = await placeOf(root, path, false);
      await folder.getFileHandle(name);
      await removeFile(folder, name, { text });
    } catch (error) {
      if (error instanceof ChangedOnDiskError) kept.push(path);
      else if (!isNotFoundError(error)) throw error;
    }
  }
  return kept;
}

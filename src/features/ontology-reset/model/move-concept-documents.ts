import { createFile, createFileUnlessThere, openToChange, removeFile } from '@/shared/lib/vault-folder/checked-save';
import { isNotFoundError } from '@/shared/lib/vault-folder/not-found';
import { openVaultSidecar, VAULT_SIDECAR_DIR } from '@/shared/lib/vault-folder/vault-sidecar';

const REMOVED_DIR = 'removed';

export function removedFolderPath(stamp: string): string {
  return `${VAULT_SIDECAR_DIR}/${REMOVED_DIR}/${stamp}`;
}

/** UTC `YYYYMMDD-HHMMSS`, taken once per reset so every copy of one reset shares a folder. */
export function resetStamp(now: Date): string {
  const iso = now.toISOString();
  return `${iso.slice(0, 10).replaceAll('-', '')}-${iso.slice(11, 19).replaceAll(':', '')}`;
}

export interface MoveOutcome {
  stamp: string;
  moved: string[];
  failure: unknown;
}

export interface RestoreOutcome {
  restored: string[];
  skipped: string[];
  failure: unknown;
}

function splitPath(path: string): { folders: string[]; name: string } {
  const segments = path.split('/').filter(Boolean);
  if (segments.some((segment) => segment === '.' || segment === '..')) throw new Error(`Path leaves the folder: "${path}"`);
  const name = segments.pop();
  if (!name) throw new Error(`Empty path: "${path}"`);
  return { folders: segments, name };
}

async function walkTo(
  root: FileSystemDirectoryHandle,
  folders: readonly string[],
  create: boolean,
): Promise<FileSystemDirectoryHandle> {
  let cursor = root;
  for (const folder of folders) cursor = await cursor.getDirectoryHandle(folder, { create });
  return cursor;
}

async function folderOf(root: FileSystemDirectoryHandle, path: string, create: boolean) {
  const { folders, name } = splitPath(path);
  return { folder: await walkTo(root, folders, create), name };
}

interface ReadFile {
  /** The exact text, a leading BOM kept: a copy must be the file as it is on disk. */
  text: string;
  folder: FileSystemDirectoryHandle;
  name: string;
}

async function readFile(root: FileSystemDirectoryHandle, path: string): Promise<ReadFile> {
  const { folder, name } = await folderOf(root, path, false);
  const { text } = await openToChange(folder, name);
  if (text === null) throw new DOMException(`File not found: ${path}`, 'NotFoundError');
  return { text, folder, name };
}

async function fileExists(root: FileSystemDirectoryHandle, path: string): Promise<boolean> {
  try {
    const { folder, name } = await folderOf(root, path, false);
    await folder.getFileHandle(name);
    return true;
  } catch (error) {
    if (isNotFoundError(error)) return false;
    throw error;
  }
}

async function ensureRemovedFolder(root: FileSystemDirectoryHandle): Promise<void> {
  await openVaultSidecar(root, { create: true });
}

/**
 * Copies each file into the reset's folder and removes the original only after its copy was
 * written, and only while it still holds what was copied. The first failure stops the run, so no
 * original goes without a copy.
 */
export async function moveConceptDocuments(
  root: FileSystemDirectoryHandle,
  paths: readonly string[],
  stamp: string,
): Promise<MoveOutcome> {
  const moved: string[] = [];
  const keptIn = removedFolderPath(stamp);
  try {
    await ensureRemovedFolder(root);
    for (const path of paths) {
      const { text, folder, name } = await readFile(root, path);
      const kept = await folderOf(root, `${keptIn}/${path}`, true);
      await createFile(kept.folder, kept.name, text);
      await removeFile(folder, name, { text });
      moved.push(path);
    }
  } catch (failure) {
    return { stamp, moved, failure };
  }
  return { stamp, moved, failure: null };
}

/** A reset's folder name, as `resetStamp` writes it; a name sorts by its time. */
const STAMP_NAME = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/u;

/** When the reset named `stamp` was made. */
export function resetTime(stamp: string): Date {
  return new Date(stamp.replace(STAMP_NAME, '$1-$2-$3T$4:$5:$6Z'));
}

async function filesUnder(folder: FileSystemDirectoryHandle, base = ''): Promise<string[]> {
  const paths: string[] = [];
  for await (const entry of folder.values()) {
    const path = `${base}${entry.name}`;
    if (entry.kind === 'directory') paths.push(...(await filesUnder(entry as FileSystemDirectoryHandle, `${path}/`)));
    else if (entry.name.endsWith('.md')) paths.push(path);
  }
  return paths;
}

/**
 * The last reset, read from the copies it left, so its Undo outlives a toast and a restart. A reset
 * that was put back leaves no copy and answers `null`; an older one is never offered in its place.
 */
export async function readLastReset(root: FileSystemDirectoryHandle): Promise<{ stamp: string; moved: string[] } | null> {
  try {
    const removed = await walkTo(root, [VAULT_SIDECAR_DIR, REMOVED_DIR], false);
    let last: FileSystemDirectoryHandle | null = null;
    for await (const entry of removed.values()) {
      if (entry.kind === 'directory' && STAMP_NAME.test(entry.name) && (!last || entry.name > last.name)) last = entry as FileSystemDirectoryHandle;
    }
    if (!last) return null;
    const moved = (await filesUnder(last)).sort();
    return moved.length > 0 ? { stamp: last.name, moved } : null;
  } catch (error) {
    if (isNotFoundError(error)) return null;
    throw error;
  }
}

export async function restoreConceptDocuments(
  root: FileSystemDirectoryHandle,
  paths: readonly string[],
  stamp: string,
): Promise<RestoreOutcome> {
  const restored: string[] = [];
  const skipped: string[] = [];
  const keptIn = removedFolderPath(stamp);
  try {
    for (const path of paths) {
      if (await fileExists(root, path)) {
        skipped.push(path);
        continue;
      }
      const copy = await readFile(root, `${keptIn}/${path}`);
      const { folder, name } = await folderOf(root, path, true);
      if (!(await createFileUnlessThere(folder, name, copy.text))) {
        skipped.push(path);
        continue;
      }
      await removeFile(copy.folder, copy.name, { text: copy.text });
      restored.push(path);
    }
  } catch (failure) {
    return { restored, skipped, failure };
  }
  return { restored, skipped, failure: null };
}

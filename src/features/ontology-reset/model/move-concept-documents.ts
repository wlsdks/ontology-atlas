import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { createFile, createFileUnlessThere, openToChange, removeFile } from '@/shared/lib/vault-folder/checked-save';
import { readNoteTexts } from '@/shared/lib/vault-folder/native-vault/tauri-note-texts';
import { isNotFoundError } from '@/shared/lib/vault-folder/not-found';
import { openVaultSidecar, VAULT_SIDECAR_DIR } from '@/shared/lib/vault-folder/vault-sidecar';
import { conceptDocumentPaths } from './concept-documents';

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
  /** Left in the reset's folder because another file holds their place. */
  skipped: string[];
  /** Left there because they could not be put back; `failure` is the first reason. */
  failed: string[];
  failure: unknown;
}

/** Told of each document, so its caller can say how far the run is and answer for a change before it is seen. */
export interface MoveWatcher {
  /** `path` is about to be taken away, or put back. */
  onStart: (path: string) => void;
  /** `isDone` is whether its file changed. */
  onEnd: (path: string, isDone: boolean) => void;
}

const UNWATCHED: MoveWatcher = { onStart: () => {}, onEnd: () => {} };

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

/** For a copy that is only left over or left out: the documents themselves are where they should be. */
const logged = (error: unknown) => reportWebviewError('error', error);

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
  watcher: MoveWatcher = UNWATCHED,
): Promise<MoveOutcome> {
  const moved: string[] = [];
  const keptIn = removedFolderPath(stamp);
  try {
    await ensureRemovedFolder(root);
    for (const path of paths) {
      const { text, folder, name } = await readFile(root, path);
      const kept = await folderOf(root, `${keptIn}/${path}`, true);
      await createFile(kept.folder, kept.name, text);
      watcher.onStart(path);
      try {
        await removeFile(folder, name, { text });
      } catch (failure) {
        // The copy goes only while the document is there: a removal can fail after it took the file.
        const isThere = await fileExists(root, path).catch(() => false);
        watcher.onEnd(path, !isThere);
        if (isThere) await removeFile(kept.folder, kept.name, { text }).catch(logged);
        throw failure;
      }
      watcher.onEnd(path, true);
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

/** Whether the reset named `stamp` already keeps a copy of one of `paths`, which another may not replace. */
export async function keepsCopyOf(root: FileSystemDirectoryHandle, stamp: string, paths: readonly string[]): Promise<boolean> {
  for (const path of paths) if (await fileExists(root, `${removedFolderPath(stamp)}/${path}`)) return true;
  return false;
}

/** Whether a reset can have made this folder: a real time that has passed. */
function isResetStamp(name: string, now: Date): boolean {
  if (!STAMP_NAME.test(name)) return false;
  const made = resetTime(name);
  return !Number.isNaN(made.getTime()) && made <= now && resetStamp(made) === name;
}

/** The Markdown files under `folder`, by their paths in it. */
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
 * Those of `copies` a reset can have moved. A shared folder can arrive with any file in the resets'
 * folder, so a copy is judged by its path and its text as `conceptDocumentPaths` judges a document.
 */
async function movable(copies: ReadonlyArray<{ path: string; text: string }>): Promise<string[]> {
  const notes = await readNoteTexts(copies.map(({ text }) => text));
  return conceptDocumentPaths(copies.map(({ path }, index) => ({ path, frontmatter: notes[index]!.frontmatter })));
}

async function textsUnder(folder: FileSystemDirectoryHandle, paths: readonly string[]): Promise<{ path: string; text: string }[]> {
  const read: { path: string; text: string }[] = [];
  for (const path of paths) {
    // One that cannot be read as text was never moved by a reset, which reads each document first.
    try {
      read.push({ path, text: (await readFile(folder, path)).text });
    } catch (error) {
      logged(error);
    }
  }
  return read;
}

/**
 * The last reset, read from the copies it left, so its Undo outlives a toast and a restart. A reset
 * that was put back leaves no copy and answers `null`; an older one is never offered in its place. A
 * folder that holds only what no reset moves was not made by one and is passed over.
 */
export async function readLastReset(
  root: FileSystemDirectoryHandle,
  now: Date = new Date(),
): Promise<{ stamp: string; moved: string[] } | null> {
  try {
    const removed = await walkTo(root, [VAULT_SIDECAR_DIR, REMOVED_DIR], false);
    const resets: FileSystemDirectoryHandle[] = [];
    for await (const entry of removed.values()) {
      if (entry.kind === 'directory' && isResetStamp(entry.name, now)) resets.push(entry as FileSystemDirectoryHandle);
    }
    resets.sort((a, b) => (a.name < b.name ? 1 : -1));
    for (const reset of resets) {
      const files = (await filesUnder(reset)).sort();
      if (files.length === 0) return null;
      const moved = await movable(await textsUnder(reset, files));
      if (moved.length > 0) return { stamp: reset.name, moved };
    }
    return null;
  } catch (error) {
    if (isNotFoundError(error)) return null;
    throw error;
  }
}

type PutBack = 'restored' | 'skipped' | 'already back';

async function putBack(root: FileSystemDirectoryHandle, path: string, stamp: string, watcher: MoveWatcher): Promise<PutBack> {
  const kept = `${removedFolderPath(stamp)}/${path}`;
  if (await fileExists(root, path)) return (await fileExists(root, kept)) ? 'skipped' : 'already back';
  const copy = await readFile(root, kept);
  if ((await movable([{ path, text: copy.text }])).length === 0) throw new Error(`No reset moves this file: ${path}`);
  const { folder, name } = await folderOf(root, path, true);
  watcher.onStart(path);
  let isMade = false;
  try {
    isMade = await createFileUnlessThere(folder, name, copy.text);
  } finally {
    watcher.onEnd(path, isMade);
  }
  if (!isMade) return 'skipped';
  // The document is back whether or not its copy goes.
  await removeFile(copy.folder, copy.name, { text: copy.text }).catch(logged);
  return 'restored';
}

/** Puts back each of `paths` it can; one that fails keeps its copy and does not stop the rest. */
export async function restoreConceptDocuments(
  root: FileSystemDirectoryHandle,
  paths: readonly string[],
  stamp: string,
  watcher: MoveWatcher = UNWATCHED,
): Promise<RestoreOutcome> {
  const outcome: RestoreOutcome = { restored: [], skipped: [], failed: [], failure: null };
  for (const path of paths) {
    try {
      const done = await putBack(root, path, stamp, watcher);
      if (done !== 'already back') outcome[done].push(path);
    } catch (failure) {
      outcome.failed.push(path);
      outcome.failure ??= failure;
    }
  }
  return outcome;
}

import { CodedFailure } from '@/shared/lib/failures/failure-code';
import { ChangedOnDiskError, changedOnDiskErrorOf } from './native-vault/changed-on-disk';
import { nativePlaceOf, type NativePlace } from './native-vault/tauri-vault-runtime';
import type { SaveOver } from './native-vault/vault-edit-protocol';
import { isNotFoundError } from './not-found';

/**
 * The only way the page writes or removes a file of the open folder. Each function states what is at
 * the name: a version somebody read, or nothing. The writer looks again right before its rename and
 * throws `ChangedOnDiskError`, so a file an agent, an editor or a sync client wrote meanwhile is kept.
 * `vault-writes.contract.test.ts` refuses a writer that goes around this module.
 */

/** A version of a file somebody read: its exact text, or its time when its bytes are no text. */
export type SeenVersion = Extract<SaveOver, object>;

const exactUtf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** The text bytes hold, a leading BOM kept; `null` when they are not UTF-8. */
function exactTextOf(bytes: ArrayBuffer): string | null {
  try {
    return exactUtf8.decode(bytes);
  } catch {
    return null;
  }
}

/** The version `file` was read at, for the save or the removal made from it. */
export async function versionOf(file: File): Promise<SeenVersion> {
  const text = exactTextOf(await file.arrayBuffer());
  return text === null ? { readAt: file.lastModified } : { text };
}

/** Replaces `file` with `text`, only while it still is the version `seen`. */
export async function replaceFile(file: FileSystemFileHandle, text: string, seen: SeenVersion): Promise<void> {
  const place = nativePlaceOf(file);
  if (place) return invokeWrite(place, 'write_vault_text_file', { content: text, over: seen });
  if (!(await isStill(file, seen))) throw changed(file.name);
  await writePlain(file, text);
}

/** Makes the file `name`; throws `ChangedOnDiskError` when one is there, whatever it holds. */
export async function createFile(directory: FileSystemDirectoryHandle, name: string, text: string): Promise<void> {
  const place = nativePlaceOf(directory, name);
  if (place) return invokeWrite(place, 'write_vault_text_file', { content: text, over: 'newFile' });
  if (await fileOrNull(directory, name)) throw changed(name);
  await writePlain(await directory.getFileHandle(name, { create: true }), text);
}

/** `createFile` where a file another writer made first is as good: `false` when one was there. */
export async function createFileUnlessThere(directory: FileSystemDirectoryHandle, name: string, text: string): Promise<boolean> {
  try {
    await createFile(directory, name, text);
    return true;
  } catch (error) {
    if (error instanceof ChangedOnDiskError) return false;
    throw error;
  }
}

/** Removes the file `name`, only while it still is the version `seen`. */
export async function removeFile(directory: FileSystemDirectoryHandle, name: string, seen: SeenVersion): Promise<void> {
  const place = nativePlaceOf(directory, name);
  if (place) return invokeWrite(place, 'remove_vault_entry', { over: seen });
  if (!(await isStill(await directory.getFileHandle(name), seen))) throw changed(name);
  await directory.removeEntry(name);
}

/** A file read to be changed: `write` replaces exactly what was read, or makes the file that was not there. */
export interface FileToChange {
  /** `null` while there is no file. */
  text: string | null;
  write(text: string): Promise<void>;
}

/** Reads the file `name` to write it back changed. One that is not UTF-8 is refused: its bytes would be lost. */
export async function openToChange(directory: FileSystemDirectoryHandle, name: string): Promise<FileToChange> {
  const file = await fileOrNull(directory, name);
  if (!file) return { text: null, write: (text) => createFile(directory, name, text) };
  const seen = await versionOf(await file.getFile());
  if (!('text' in seen)) throw new CodedFailure('not-utf8', name);
  return { text: seen.text, write: (text) => replaceFile(file, text, seen) };
}

/** Runs a read-then-write `change` again, once, when another writer came between its read and its write. */
export async function retryOnceIfChanged<Answer>(change: () => Promise<Answer>): Promise<Answer> {
  try {
    return await change();
  } catch (error) {
    if (!(error instanceof ChangedOnDiskError)) throw error;
    return change();
  }
}

/**
 * Writes one of the two records the app alone keeps in `.ontology-atlas/`, whole and unchecked: what
 * it replaces is the app's own older copy and holds no word of a person. Rust names the two
 * (`APP_RECORDS`, `src-tauri/crates/granted-vault/src/save_over.rs`) and refuses any other path.
 */
export async function writeAppRecord(sidecar: FileSystemDirectoryHandle, name: string, text: string): Promise<void> {
  const place = nativePlaceOf(sidecar, name);
  if (place) return invokeWrite(place, 'write_vault_text_file', { content: text, over: 'uncheckedAppRecord' });
  await writePlain(await sidecar.getFileHandle(name, { create: true }), text);
}

/** Removes a record `writeAppRecord` wrote, when there is one. */
export async function removeAppRecord(sidecar: FileSystemDirectoryHandle, name: string): Promise<void> {
  if (!(await fileOrNull(sidecar, name))) return;
  const place = nativePlaceOf(sidecar, name);
  if (place) return invokeWrite(place, 'remove_vault_entry', { over: 'uncheckedAppRecord' });
  await sidecar.removeEntry(name);
}

async function fileOrNull(directory: FileSystemDirectoryHandle, name: string): Promise<FileSystemFileHandle | null> {
  try {
    return await directory.getFileHandle(name);
  } catch (error) {
    if (isNotFoundError(error)) return null;
    throw error;
  }
}

async function invokeWrite(
  { invoke, rootPath, relativePath }: NativePlace,
  command: 'write_vault_text_file' | 'remove_vault_entry',
  request: { over: SaveOver; content?: string },
): Promise<void> {
  try {
    await invoke(command, { rootPath, relativePath, ...request });
  } catch (error) {
    throw changedOnDiskErrorOf(error, relativePath) ?? error;
  }
}

function changed(name: string): ChangedOnDiskError {
  return new ChangedOnDiskError(name, Number.NaN, Number.NaN, `${name} is not what it was read as (changed on disk)`);
}

/*
 * A handle that is not the app's own: the read-only example folder, whose writes refuse, and a folder
 * held in memory. The browser's interface has no check at the rename, so it is made right before.
 */
async function isStill(file: FileSystemFileHandle, seen: SeenVersion): Promise<boolean> {
  const now = await versionOf(await file.getFile());
  return 'text' in seen ? 'text' in now && now.text === seen.text : 'readAt' in now && now.readAt === seen.readAt;
}

async function writePlain(file: FileSystemFileHandle, text: string): Promise<void> {
  const writable = await file.createWritable();
  await writable.write(text);
  await writable.close();
}

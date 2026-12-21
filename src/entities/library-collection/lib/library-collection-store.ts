import {
  readTauriLibraryCollections,
  writeTauriLibraryCollections,
} from '@/shared/lib/vault-folder/native-vault/tauri-library-collections';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { parseLibraryCollections, serializeLibraryCollections, type LibraryCollections, type LibraryCollectionsParseResult } from '../model/library-collection';

export interface LibraryCollectionsSnapshot {
  parsed: LibraryCollectionsParseResult;
  /** Exact bytes used for compare-before-save; null means the file was absent. */
  expectedContent: string | null;
}

export class LibraryCollectionsConflictError extends Error {
  override name = 'LibraryCollectionsConflictError';
  readonly currentContent: string | null;
  constructor(currentContent: string | null) {
    super('Library collections changed on disk. Reload before saving again.');
    this.currentContent = currentContent;
  }
}

export class LibraryCollectionsStaleCompletionError extends Error {
  override name = 'LibraryCollectionsStaleCompletionError';
  constructor() { super('The selected vault changed while collections were being saved. Discard this completion and reload the saved vault before editing it again.'); }
}

const queues = new WeakMap<FileSystemDirectoryHandle, Promise<void>>();

/** A not-found read means nothing saved yet; the app rejects with a string, not an `Error`. */
export function isMissingLibraryCollectionsError(error: unknown): boolean {
  const message = typeof error === 'string' ? error : error instanceof Error ? error.message : null;
  return message !== null && /not found|no such file|os error 2\b|ENOENT/i.test(message);
}

/** Every folder the app opens has a root path; a handle without one has nothing saved. */
async function readRaw(handle: FileSystemDirectoryHandle): Promise<string | null> {
  const rootPath = getTauriVaultRootPath(handle);
  if (!rootPath) return null;
  try { return await readTauriLibraryCollections(rootPath); }
  catch (error) { if (isMissingLibraryCollectionsError(error)) return null; throw error; }
}

export async function loadLibraryCollections(handle: FileSystemDirectoryHandle): Promise<LibraryCollectionsSnapshot> {
  const raw = await readRaw(handle);
  return { parsed: parseLibraryCollections(raw), expectedContent: raw };
}

/**
 * Saves against the caller's captured handle; `isCurrent` rejects stale work before and after the
 * write. Writes to one folder are serialized, and Rust compares the file with the snapshot's bytes
 * before replacing it.
 */
export async function saveLibraryCollections(
  capturedHandle: FileSystemDirectoryHandle,
  snapshot: LibraryCollectionsSnapshot,
  value: LibraryCollections,
  isCurrent: () => boolean,
): Promise<LibraryCollectionsSnapshot> {
  if (snapshot.parsed.status === 'corrupt' || snapshot.parsed.status === 'unsupported') {
    throw new Error('Reload or repair the existing collection file before saving.');
  }
  const previous = queues.get(capturedHandle) ?? Promise.resolve();
  let release!: () => void;
  const turn = new Promise<void>((resolve) => { release = resolve; });
  queues.set(capturedHandle, previous.then(() => turn));
  await previous;
  try {
    const content = serializeLibraryCollections(value);
    const rootPath = getTauriVaultRootPath(capturedHandle);
    if (!isCurrent()) throw new Error('The selected vault changed before collections could be saved.');
    const result = rootPath ? await writeTauriLibraryCollections(rootPath, snapshot.expectedContent, content) : null;
    if (!result) throw new Error('The installed app collection writer is unavailable.');
    if (!result.written) throw new LibraryCollectionsConflictError(result.currentContent);
    if (!isCurrent()) throw new LibraryCollectionsStaleCompletionError();
    return { parsed: { status: 'ready', value }, expectedContent: content };
  } finally {
    release();
  }
}

import { codedFailure } from '@/shared/lib/failures/failure-code';
import { writeTauriLibraryCollections } from '@/shared/lib/vault-folder/native-vault/tauri-library-collections';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { toldRecord } from '@/shared/lib/vault-folder/told-record';
import { emptyLibraryCollections, libraryCollectionsOf, serializeLibraryCollections, type LibraryCollections, type LibraryCollectionsReading } from '../model/library-collection';

export interface LibraryCollectionsSnapshot {
  parsed: LibraryCollectionsReading;
  /** Exact bytes used for compare-before-save; null means there is no file to replace. */
  expectedContent: string | null;
}

export class LibraryCollectionsConflictError extends Error {
  override name = 'LibraryCollectionsConflictError';
  constructor() { super('Library collections changed on disk. Reload before saving again.'); }
}

export class LibraryCollectionsStaleCompletionError extends Error {
  override name = 'LibraryCollectionsStaleCompletionError';
  constructor() { super('The selected vault changed while collections were being saved. Discard this completion and reload the saved vault before editing it again.'); }
}

const queues = new WeakMap<FileSystemDirectoryHandle, Promise<void>>();

/** Rejects when the file was not read: that is not a folder nothing was saved in. */
export async function loadLibraryCollections(handle: FileSystemDirectoryHandle): Promise<LibraryCollectionsSnapshot> {
  const told = await toldRecord('vault_collections', handle);
  switch (told.kind) {
    case 'gone':
    case 'absent':
      return { parsed: { status: 'missing', value: emptyLibraryCollections() }, expectedContent: null };
    case 'blank':
      return { parsed: { status: 'missing', value: emptyLibraryCollections() }, expectedContent: told.text };
    case 'ready':
      return { parsed: { status: 'ready', value: libraryCollectionsOf(told) }, expectedContent: told.text };
    case 'unreadable':
      throw codedFailure('vault-record-unreadable');
    default:
      return { parsed: { status: told.kind }, expectedContent: null };
  }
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
  if (snapshot.parsed.status !== 'ready' && snapshot.parsed.status !== 'missing') {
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
    const isWritten = rootPath ? await writeTauriLibraryCollections(rootPath, snapshot.expectedContent, content) : null;
    if (isWritten === null) throw new Error('The installed app collection writer is unavailable.');
    if (!isWritten) throw new LibraryCollectionsConflictError();
    if (!isCurrent()) throw new LibraryCollectionsStaleCompletionError();
    return { parsed: { status: 'ready', value }, expectedContent: content };
  } finally {
    release();
  }
}

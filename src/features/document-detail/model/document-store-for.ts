import { createDocumentStore, type DocumentRef, type DocumentStore } from '@/entities/docs-vault';
import type { GrantedVaultFiles } from '@/entities/vault-session';

/** One store per folder: a detail is kept by its note's path and time, and dropped with the folder. */
const storeByRoot = new WeakMap<FileSystemDirectoryHandle, DocumentStore>();

export interface ResolvedDocumentStore {
  store: DocumentStore;
  origin: object;
}

/** `null`: no folder is open or the document has no file stamp, so nothing can read it now. */
export function documentStoreFor(
  doc: DocumentRef,
  local: GrantedVaultFiles | null,
): ResolvedDocumentStore | null {
  if (doc.mtime === undefined || !local) return null;
  let store = storeByRoot.get(local.root);
  if (!store) storeByRoot.set(local.root, (store = createDocumentStore()));
  return { store, origin: local.root };
}

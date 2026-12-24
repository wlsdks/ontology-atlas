import {
  collectionItems,
  constellationFolders,
  LibraryCollectionsConflictError,
  loadLibraryCollections,
  removeLibraryCollectionFolder,
  saveLibraryCollections,
  restoreLibraryCollectionFolder,
  upsertConstellation,
  type LibraryCollectionFolder,
  type LibraryCollectionItem,
  type LibraryCollections,
  type LibraryCollectionsSnapshot,
  type RemovedLibraryCollection,
} from '@/entities/library-collection';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface ConstellationMemberDraft {
  uid: string;
  lastKnownPath: string;
  label: string;
}

export interface ConstellationDraft {
  id?: string;
  name: string;
  purpose: string;
  members: readonly ConstellationMemberDraft[];
}

export interface SavedConstellation {
  folder: LibraryCollectionFolder;
  items: LibraryCollectionItem[];
}

export type SavedConstellationsState =
  | { status: 'unavailable' | 'loading'; constellations: SavedConstellation[]; error: null }
  | { status: 'ready' | 'saving'; constellations: SavedConstellation[]; error: null }
  | { status: 'corrupt' | 'unsupported' | 'newer' | 'error'; constellations: SavedConstellation[]; error: string };

export type SavedConstellationsReloadResult =
  | { status: 'ready'; constellations: SavedConstellation[] }
  | { status: 'unavailable' | 'stale' }
  | { status: 'corrupt' | 'unsupported' | 'newer' | 'error'; error: string };

export function isSavedConstellationsConflict(error: unknown): boolean {
  return error instanceof LibraryCollectionsConflictError;
}

function collect(value: LibraryCollections): SavedConstellation[] {
  return constellationFolders(value).map((folder) => ({ folder, items: collectionItems(value, folder.id) }));
}

function editableValue(snapshot: LibraryCollectionsSnapshot | null): LibraryCollections | null {
  if (!snapshot) return null;
  return snapshot.parsed.status === 'ready' || snapshot.parsed.status === 'missing'
    ? snapshot.parsed.value
    : null;
}

function uid(): string {
  return crypto.randomUUID();
}

/** The mounted readers of saved sets, told what another screen, or Undo, wrote to the file. */
const readers = new Set<(handle: FileSystemDirectoryHandle, snapshot: LibraryCollectionsSnapshot) => void>();

function tellReaders(handle: FileSystemDirectoryHandle, snapshot: LibraryCollectionsSnapshot): void {
  for (const read of readers) read(handle, snapshot);
}

/**
 * Writes a deleted set back into the folder it was deleted from, whichever screen is open by then.
 * The file is read first, so a set changed since keeps its change; a write that lands in between is
 * read once more.
 */
export async function restoreConstellation(handle: FileSystemDirectoryHandle, removed: RemovedLibraryCollection): Promise<void> {
  const restore = async () => {
    const snapshot = await loadLibraryCollections(handle);
    const current = editableValue(snapshot);
    if (!current) throw new Error('The saved sets cannot be read, so nothing was put back.');
    return saveLibraryCollections(handle, snapshot, restoreLibraryCollectionFolder(current, removed), () => true);
  };
  const saved = await restore().catch((error: unknown) => {
    if (isSavedConstellationsConflict(error)) return restore();
    throw error;
  });
  tellReaders(handle, saved);
}

export function useSavedConstellations(handle: FileSystemDirectoryHandle | null) {
  const handleRef = useRef(handle);
  const snapshotRef = useRef<LibraryCollectionsSnapshot | null>(null);
  const operationRef = useRef(0);
  const savingRef = useRef(false);
  const [state, setState] = useState<SavedConstellationsState>({
    status: handle ? 'loading' : 'unavailable',
    constellations: [],
    error: null,
  });
  // Committed before the load effect below reads it, never during render.
  useLayoutEffect(() => { handleRef.current = handle; }, [handle]);

  const reload = useCallback(async (): Promise<SavedConstellationsReloadResult> => {
    const captured = handleRef.current;
    const operation = ++operationRef.current;
    if (!captured) {
      snapshotRef.current = null;
      setState({ status: 'unavailable', constellations: [], error: null });
      return { status: 'unavailable' };
    }
    setState((current) => ({ ...current, status: 'loading', error: null }));
    try {
      const snapshot = await loadLibraryCollections(captured);
      if (handleRef.current !== captured || operationRef.current !== operation) return { status: 'stale' };
      snapshotRef.current = snapshot;
      if (snapshot.parsed.status !== 'ready' && snapshot.parsed.status !== 'missing') {
        setState({ status: snapshot.parsed.status, constellations: [], error: snapshot.parsed.reason });
        return { status: snapshot.parsed.status, error: snapshot.parsed.reason };
      } else {
        const value = editableValue(snapshot);
        const constellations = value ? collect(value) : [];
        setState({ status: 'ready', constellations, error: null });
        return { status: 'ready', constellations };
      }
    } catch (error) {
      if (handleRef.current !== captured || operationRef.current !== operation) return { status: 'stale' };
      const message = error instanceof Error ? error.message : String(error);
      setState({ status: 'error', constellations: [], error: message });
      return { status: 'error', error: message };
    }
  }, []);

  useEffect(() => { void reload(); }, [handle, reload]);

  useEffect(() => {
    const read = (restored: FileSystemDirectoryHandle, snapshot: LibraryCollectionsSnapshot) => {
      const value = editableValue(snapshot);
      // A save on its way is compared with the file, so it meets this write as a conflict of its own.
      if (restored !== handleRef.current || !value || savingRef.current) return;
      operationRef.current += 1;
      snapshotRef.current = snapshot;
      setState({ status: 'ready', constellations: collect(value), error: null });
    };
    readers.add(read);
    return () => void readers.delete(read);
  }, []);

  const persist = useCallback(async (next: LibraryCollections) => {
    const captured = handleRef.current;
    const snapshot = snapshotRef.current;
    const operation = ++operationRef.current;
    if (!captured || !snapshot || !editableValue(snapshot)) {
      throw new Error('Saved constellations are not ready to edit.');
    }
    setState((current) => ({ ...current, status: 'saving', error: null }));
    savingRef.current = true;
    try {
      const saved = await saveLibraryCollections(
        captured,
        snapshot,
        next,
        () => handleRef.current === captured && operationRef.current === operation,
      );
      if (handleRef.current !== captured || operationRef.current !== operation) return;
      savingRef.current = false;
      tellReaders(captured, saved);
    } catch (error) {
      // A failed save is the editor's to report; the list still holds what was read, so it stays `ready`.
      if (handleRef.current === captured && operationRef.current === operation) {
        setState((current) => ({ ...current, status: 'ready', error: null }));
      }
      throw error;
    } finally {
      savingRef.current = false;
    }
  }, []);

  const saveConstellation = useCallback(async (draft: ConstellationDraft) => {
    const snapshot = snapshotRef.current;
    const current = editableValue(snapshot);
    if (!current) {
      throw new Error('Saved constellations are not ready to edit.');
    }
    const existing = draft.id ? current.folders.find((folder) => folder.id === draft.id) : null;
    const now = new Date().toISOString();
    const id = existing?.id ?? uid();
    const folder: LibraryCollectionFolder = {
      ...existing,
      id,
      name: draft.name.trim(),
      parentId: null,
      order: existing?.order ?? constellationFolders(current).length,
      presentation: 'constellation',
      purpose: draft.purpose.trim() || undefined,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    const existingItemsByUid = new Map(
      current.items
        .filter((item) => item.folderId === id && item.target.kind === 'ontology')
        .map((item) => [item.target.kind === 'ontology' ? item.target.uid : '', item]),
    );
    const items: LibraryCollectionItem[] = draft.members.map((member, order) => {
      const saved = existingItemsByUid.get(member.uid);
      return {
        ...saved,
        id: saved?.id ?? uid(),
        folderId: id,
        order,
        label: member.label,
        target: { ...saved?.target, kind: 'ontology', uid: member.uid, lastKnownPath: member.lastKnownPath },
      };
    });
    await persist(upsertConstellation(current, folder, items));
    return id;
  }, [persist]);

  /**
   * Deletes a set and answers what left the file, for `restoreConstellation`; `null` when the file
   * no longer holds it. A file that changed outside is read once more, as one id names one set.
   */
  const deleteConstellation = useCallback(async (id: string): Promise<RemovedLibraryCollection | null> => {
    const remove = async () => {
      const current = editableValue(snapshotRef.current);
      if (!current) throw new Error('Saved constellations are not ready to edit.');
      const { value, removed } = removeLibraryCollectionFolder(current, id);
      if (removed.folders.length === 0) return null;
      await persist(value);
      return removed;
    };
    return remove().catch(async (error: unknown) => {
      if (!isSavedConstellationsConflict(error)) throw error;
      await reload();
      return remove();
    });
  }, [persist, reload]);

  return { ...state, reload, saveConstellation, deleteConstellation };
}

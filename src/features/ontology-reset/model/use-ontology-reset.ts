import { useEffect, useMemo, useState } from 'react';

import { verifyHandlePermission } from '@/entities/local-fs-handle';
import { useLocalVault } from '@/entities/vault-session';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { conceptDocumentPaths } from './concept-documents';
import {
  moveConceptDocuments,
  readLastReset,
  resetStamp,
  restoreConceptDocuments,
  type MoveOutcome,
  type RestoreOutcome,
} from './move-concept-documents';

export interface ClearedConcepts {
  stamp: string;
  moved: readonly string[];
}

async function writableRoot(handle: FileSystemDirectoryHandle | null): Promise<FileSystemDirectoryHandle> {
  if (!handle) throw new Error('Vault is not open');
  if ((await verifyHandlePermission(handle, 'readwrite', { ask: true })) !== 'granted') {
    throw new Error('Write permission denied');
  }
  return handle;
}

/**
 * Clears the open folder's concept documents into `.ontology-atlas/removed/<stamp>/` and puts
 * them back. The session reloads once per action, after the last file, not per file. `undoable` is
 * the last reset as its folder holds it, less any document whose place holds a file again.
 */
export function useOntologyReset() {
  const localVault = useLocalVault('handle', 'manifest', 'status');
  const loaded = localVault.status === 'loaded' && localVault.manifest !== null;
  const handle = loaded ? localVault.handle : null;
  const manifest = loaded ? localVault.manifest : null;
  const paths = useMemo(() => (manifest ? conceptDocumentPaths(manifest.docs) : []), [manifest]);
  const { refresh, markSelfWrite } = localVault;

  const [last, setLast] = useState<{ handle: FileSystemDirectoryHandle; cleared: ClearedConcepts | null } | null>(null);
  // The manifest is a dependency because each clear, undo and outside change ends in a new one.
  useEffect(() => {
    if (!handle) return undefined;
    let current = true;
    readLastReset(handle).then(
      (cleared) => { if (current) setLast({ handle, cleared }); },
      (error: unknown) => {
        reportWebviewError('error', error);
        if (current) setLast({ handle, cleared: null });
      },
    );
    return () => { current = false; };
  }, [handle, manifest]);
  const undoable = useMemo((): ClearedConcepts | null => {
    if (!manifest || !last?.cleared || last.handle !== handle) return null;
    const there = new Set(manifest.docs.map((doc) => doc.path));
    const moved = last.cleared.moved.filter((path) => !there.has(path));
    return moved.length > 0 ? { stamp: last.cleared.stamp, moved } : null;
  }, [handle, last, manifest]);

  const clear = async (): Promise<ClearedConcepts> => {
    const root = await writableRoot(handle);
    const outcome: MoveOutcome = await moveConceptDocuments(root, paths, resetStamp(new Date()));
    if (outcome.moved.length > 0) await refresh();
    if (outcome.failure) throw outcome.failure;
    return { stamp: outcome.stamp, moved: outcome.moved };
  };

  const undo = async (cleared: ClearedConcepts): Promise<RestoreOutcome> => {
    const root = await writableRoot(handle);
    const outcome = await restoreConceptDocuments(root, cleared.moved, cleared.stamp);
    for (const path of outcome.restored) markSelfWrite(path.replace(/\.md$/, ''));
    if (outcome.restored.length > 0) await refresh();
    if (outcome.failure) throw outcome.failure;
    return outcome;
  };

  return { conceptCount: paths.length, ready: loaded, undoable, clear, undo };
}

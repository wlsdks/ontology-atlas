import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { verifyHandlePermission } from '@/entities/local-fs-handle';
import { useLocalVault } from '@/entities/vault-session';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { conceptDocumentPaths } from './concept-documents';
import {
  keepsCopyOf,
  moveConceptDocuments,
  readLastReset,
  resetStamp,
  restoreConceptDocuments,
  type MoveOutcome,
  type MoveWatcher,
  type RestoreOutcome,
} from './move-concept-documents';
import { asResetRun, readResetRun, subscribeResetRuns } from './reset-runs';

export interface ClearedConcepts {
  stamp: string;
  moved: readonly string[];
}

/*
 * Both by folder and outside the component: Settings can close under a clear or an undo, and the
 * clear's toast keeps the undo of the screen that made it.
 */
/** A clear that stopped partway; the next one goes on in its folder, so one Undo covers both. */
const unfinishedClears = new WeakMap<FileSystemDirectoryHandle, ClearedConcepts>();
/** The stamps being put back right now. */
const runningUndos = new WeakMap<FileSystemDirectoryHandle, Set<string>>();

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
  const { refresh, markSelfWrite, unmarkSelfWrite } = localVault;
  const run = useSyncExternalStore(subscribeResetRuns, useCallback(() => readResetRun(handle), [handle]), () => null);
  const isRunning = run !== null;

  const [last, setLast] = useState<{ handle: FileSystemDirectoryHandle; cleared: ClearedConcepts | null } | null>(null);
  // The manifest is a dependency because each clear, undo and outside change ends in a new one. While
  // a run goes on the folder is read many times over, and each would read every copy again.
  useEffect(() => {
    if (!handle || isRunning) return undefined;
    let current = true;
    readLastReset(handle).then(
      (cleared) => { if (current) setLast({ handle, cleared }); },
      (error: unknown) => {
        reportWebviewError('error', error);
        if (current) setLast({ handle, cleared: null });
      },
    );
    return () => { current = false; };
  }, [handle, isRunning, manifest]);
  const undoable = useMemo((): ClearedConcepts | null => {
    if (!manifest || !last?.cleared || last.handle !== handle) return null;
    const there = new Set(manifest.docs.map((doc) => doc.path));
    const moved = last.cleared.moved.filter((path) => !there.has(path));
    return moved.length > 0 ? { stamp: last.cleared.stamp, moved } : null;
  }, [handle, last, manifest]);

  /**
   * Marks each document as the app's own change before it happens, since the folder is read again
   * while the run goes on, and takes the mark back from one that did not change. A file taken away
   * and put back as it was is no edit by the person.
   */
  const watch = (step: () => void): MoveWatcher => {
    const slugOf = (path: string) => path.replace(/\.md$/, '');
    return {
      onStart: (path) => markSelfWrite(slugOf(path), { isEdit: false }),
      onEnd: (path, isDone) => {
        if (!isDone) unmarkSelfWrite(slugOf(path), { isEdit: false });
        step();
      },
    };
  };

  /** Clears the documents the person was asked about: one written since stays, and one that has left needs no clearing. */
  const clear = async (asked: readonly string[]): Promise<ClearedConcepts> => {
    const root = await writableRoot(handle);
    const there = new Set(paths);
    const going = asked.filter((path) => there.has(path));
    const stopped = unfinishedClears.get(root);
    // A document written again since then would replace its own copy, so that clear gets a folder of its own.
    const goesOn = stopped && !(await keepsCopyOf(root, stopped.stamp, going)) ? stopped : null;
    // The folder's new reading belongs to the run: its count stands until the map shows what it did.
    return asResetRun(root, 'clear', going.length, async (step) => {
      const outcome: MoveOutcome = await moveConceptDocuments(root, going, goesOn?.stamp ?? resetStamp(new Date()), watch(step));
      const cleared = { stamp: outcome.stamp, moved: [...(goesOn?.moved ?? []), ...outcome.moved] };
      if (outcome.failure) unfinishedClears.set(root, cleared);
      else unfinishedClears.delete(root);
      if (outcome.moved.length > 0) await refresh();
      if (outcome.failure) throw outcome.failure;
      return cleared;
    });
  };

  const putBack = async (cleared: ClearedConcepts): Promise<RestoreOutcome> => {
    const root = await writableRoot(handle);
    unfinishedClears.delete(root);
    return asResetRun(root, 'undo', cleared.moved.length, async (step) => {
      const outcome = await restoreConceptDocuments(root, cleared.moved, cleared.stamp, watch(step));
      if (outcome.restored.length > 0) await refresh();
      return outcome;
    });
  };

  /** `null` while the same clear is already being put back. */
  const undo = (cleared: ClearedConcepts): Promise<RestoreOutcome> | null => {
    if (!handle) return putBack(cleared);
    const running = runningUndos.get(handle) ?? new Set<string>();
    if (running.has(cleared.stamp)) return null;
    runningUndos.set(handle, running.add(cleared.stamp));
    return putBack(cleared).finally(() => running.delete(cleared.stamp));
  };

  return { conceptPaths: paths, ready: loaded, undoable, run, clear, undo };
}

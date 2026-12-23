import { useCallback, useEffect, useRef, useState } from 'react';

import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import {
  checkGrayAreaEvidence,
  grayAreaSourceAccessRequired,
  previewGrayAreaScope,
  readGrayAreaChange,
  readGrayAreaEvidence,
  type GrayAreaScopePreview,
  type GrayAreaSnapshot,
} from '@/shared/lib/project-source/tauri-gray-area';
import { pickTauriSourceDirectory } from '@/shared/lib/vault-folder/native-vault/tauri-project-source';

import { checkMemoryKey } from './forget';

export interface GrayAreaSelection {
  projectSlug: string;
  projectUid?: string;
  uids: string[];
  /** The chosen concepts by name. */
  names: string[];
  /** What the choice is called: the one concept, or the saved set; null for several without a name. */
  label: string | null;
  /** One per opening of the panel: what the panel holds lives under it. */
  key: string;
}

/** What a finished check holds while the person is on another screen; nothing of it outlives the app's run. */
interface Kept {
  scope: GrayAreaScopePreview;
  snapshot: GrayAreaSnapshot;
  /** The documents as they stood when it was read. */
  revision: string;
}

interface Options {
  /** The panel stands on screen; closed, it reads and keeps nothing more. */
  shown: boolean;
  vaultPath: string | null;
  selection: GrayAreaSelection;
  /** Changes whenever a document of the folder does. */
  revision: string;
  /** Changes whenever this panel's own review mark, or its Undo, wrote a document. */
  ownWrites: unknown;
  /** Such a write is under way. */
  writing: boolean;
}

export type SourceSelectionError = 'sourceSelectionFailed' | 'sourceSelectionMismatch';

/** Lines already read stay with a finding that is still about the same two commits. */
function carryChanges(next: GrayAreaSnapshot, before: GrayAreaSnapshot | undefined): GrayAreaSnapshot {
  if (!before) return next;
  return {
    ...next,
    drift: next.drift.map((row) => {
      const same = before.drift.find((old) =>
        old.path === row.path && old.slug === row.slug && old.sourceCommit === row.sourceCommit && old.documentCommit === row.documentCommit);
      return same?.change === undefined ? row : { ...row, change: same.change };
    }),
  };
}

/**
 * One check of the chosen concepts: which code folder it would read, the press that reads it, and
 * whether what it found still stands. It reads code only after `check`, and again without a press only
 * for the folder that press agreed to.
 */
export function useGrayAreaCheck({ shown, vaultPath, selection, revision, ownWrites, writing }: Options) {
  const [kept, setKept] = useArrivalMemory<Kept | null>(vaultPath ? checkMemoryKey(selection) : null, null);
  const [scope, setScope] = useState<GrayAreaScopePreview | null>(kept?.scope ?? null);
  const [error, setError] = useState<unknown>(null);
  const [checking, setChecking] = useState(false);
  /** How long the check under way has taken, in milliseconds. */
  const [checkingFor, setCheckingFor] = useState(0);
  useEffect(() => {
    if (!checking) return;
    const began = performance.now();
    const timer = setInterval(() => setCheckingFor(performance.now() - began), 1_000);
    return () => { clearInterval(timer); setCheckingFor(0); };
  }, [checking]);
  const [stale, setStale] = useState(false);
  const [sourceSelection, setSourceSelection] = useState<{ busy: boolean; error: SourceSelectionError | null }>({ busy: false, error: null });
  /** The result as last written, for work that outlives the render it began in. */
  const latest = useRef(kept);
  /** Each start of a read; an older one that ends later says nothing. */
  const turn = useRef(0);
  /** The reading back of this panel's own write. */
  const settling = useRef<Promise<void> | null>(null);
  const store = useCallback((next: Kept | null) => {
    latest.current = next;
    setKept(next);
  }, [setKept]);
  const { projectSlug, uids } = selection;
  const revisionNow = useRef(revision);
  useEffect(() => { revisionNow.current = revision; }, [revision]);

  const read = useCallback(async (from: GrayAreaScopePreview, ticket: number) => {
    const asOf = revisionNow.current;
    const snapshot = await readGrayAreaEvidence(vaultPath!, projectSlug, uids, from.bindingDigest);
    if (ticket !== turn.current || !snapshot) return;
    store({ scope: from, snapshot: carryChanges(snapshot, latest.current?.snapshot), revision: asOf });
    setStale(false);
    setError(null);
    // With the result, or the button that stands beside it is drawn at work for a moment.
    setChecking(false);
  }, [projectSlug, store, uids, vaultPath]);

  /** Shows which folder would be read, and goes straight on when `agreed` names it. */
  const open = useCallback(async (agreed: string | null) => {
    if (!vaultPath) return;
    const ticket = ++turn.current;
    if (agreed) setChecking(true);
    try {
      const next = await previewGrayAreaScope(vaultPath, projectSlug);
      if (ticket !== turn.current || !next) return;
      setScope(next);
      setError(null);
      if (next.sourcePath === agreed) await read(next, ticket);
      else store(null);
    } catch (reason) {
      if (ticket !== turn.current) return;
      store(null);
      setError(reason);
    } finally {
      if (ticket === turn.current) setChecking(false);
    }
  }, [projectSlug, read, store, vaultPath]);

  useEffect(() => {
    if (!latest.current) void open(null);
    return () => { turn.current += 1; };
  }, [open]);

  const agreed = useRef<string | null>(kept?.scope.sourcePath ?? null);
  const check = useCallback(async () => {
    if (!scope) return;
    agreed.current = scope.sourcePath;
    const ticket = ++turn.current;
    setChecking(true);
    try {
      await read(scope, ticket);
    } catch (reason) {
      if (ticket === turn.current) { store(null); setError(reason); }
    } finally {
      if (ticket === turn.current) setChecking(false);
    }
  }, [read, scope, store]);
  /** Checks once more; a folder the person has not agreed to yet is shown first. */
  const checkAgain = useCallback(() => open(agreed.current), [open]);

  /** Reads the result again after this panel's own write; what stands stays on screen meanwhile. */
  const settle = useCallback(() => {
    const from = latest.current?.scope;
    if (!from) return;
    const ticket = ++turn.current;
    const work = read(from, ticket).catch(() => { if (ticket === turn.current) setStale(true); });
    settling.current = work;
    void work.finally(() => { if (settling.current === work) settling.current = null; });
  }, [read]);

  /** The result, once more proven against the files; null when they moved on. */
  const current = useCallback(async (): Promise<GrayAreaSnapshot | null> => {
    await settling.current;
    const held = latest.current;
    if (!held || !vaultPath) return null;
    const stands = await checkGrayAreaEvidence(vaultPath, held.snapshot).catch(() => false);
    if (stands) return latest.current?.snapshot ?? null;
    if (latest.current === held) setStale(true);
    return null;
  }, [vaultPath]);

  // Closing forgot the result (`forget.ts`): a read under way ends unheard, and nothing brings it back.
  useEffect(() => {
    if (shown) return;
    turn.current += 1;
    latest.current = null;
  }, [shown]);

  const settledWrites = useRef(ownWrites);
  useEffect(() => {
    if (writing || !latest.current) return;
    // The person checks again themselves; what was written meanwhile is then in that reading.
    if (stale) {
      settledWrites.current = ownWrites;
      return;
    }
    if (settledWrites.current !== ownWrites) {
      settledWrites.current = ownWrites;
      settle();
    } else if (latest.current.revision !== revision && !settling.current) {
      void current();
    }
  }, [current, ownWrites, revision, settle, stale, writing]);

  const reading = useRef(new Set<string>());
  /** Reads the changed lines of one document's code, once. */
  const readChange = useCallback(async (slug: string) => {
    const snapshot = latest.current?.snapshot;
    const drift = snapshot?.drift.find((row) => row.slug === slug);
    if (!snapshot || !drift || drift.change !== undefined || !vaultPath) return;
    const key = JSON.stringify([slug, drift.documentCommit, drift.sourceCommit]);
    if (reading.current.has(key)) return;
    reading.current.add(key);
    // A read that failed told nothing of a secret, so the page treats the file as one that may hold it.
    const change = await readGrayAreaChange(vaultPath, projectSlug, drift).catch(() => ({ withheld: true as const }));
    reading.current.delete(key);
    const held = latest.current;
    if (!held || change === undefined) return;
    store({
      ...held,
      snapshot: {
        ...held.snapshot,
        drift: held.snapshot.drift.map((row) =>
          row.slug === slug && row.sourceCommit === drift.sourceCommit && row.documentCommit === drift.documentCommit ? { ...row, change } : row),
      },
    });
  }, [projectSlug, store, vaultPath]);

  const access = grayAreaSourceAccessRequired(error);
  const selectSource = useCallback(async (dialogTitle: string) => {
    if (!vaultPath || !access) return;
    const ticket = turn.current;
    const settled = (failure: SourceSelectionError | null) => {
      if (ticket === turn.current) setSourceSelection({ busy: false, error: failure });
    };
    setSourceSelection({ busy: true, error: null });
    let picked: string | null;
    try {
      picked = await pickTauriSourceDirectory(dialogTitle);
    } catch {
      settled('sourceSelectionFailed');
      return;
    }
    if (ticket !== turn.current || !picked) {
      settled(null);
      return;
    }
    try {
      const next = await previewGrayAreaScope(vaultPath, projectSlug, { selectedSourcePath: picked, expectedBindingDigest: access.bindingDigest });
      settled(null);
      if (ticket !== turn.current) return;
      setScope(next);
      setError(null);
    } catch (reason) {
      const mismatch = reason === 'source_selection_mismatch';
      settled(mismatch ? 'sourceSelectionMismatch' : null);
      if (ticket === turn.current && !mismatch) setError(reason);
    }
  }, [access, projectSlug, vaultPath]);

  return {
    scope, error, access, checking, checkingFor, stale, sourceSelection,
    snapshot: kept?.snapshot ?? null,
    check, checkAgain, current, readChange, selectSource,
  };
}

export type GrayAreaCheck = ReturnType<typeof useGrayAreaCheck>;

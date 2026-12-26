import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import {
  checkGrayAreaEvidence,
  readGrayAreaChange,
  readGrayAreaEvidence,
  readGrayAreaScope,
  type CheckStop,
  type GrayAreaScopePreview,
  type GrayAreaSnapshot,
  type GrayAreaSourceAccess,
} from '../tauri-gray-area';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { pickTauriSourceDirectory } from '@/shared/lib/vault-folder/native-vault/tauri-project-source';

import { checkMemoryKey } from './forget';

export interface GrayAreaSelection {
  projectSlug: string;
  projectUid?: string;
  /** What the project whose code is compared is called. */
  projectName: string;
  uids: string[];
  /** The chosen concepts by name. */
  names: string[];
  /** What the choice is called: the one concept, or the saved set; null for several without a name. */
  label: string | null;
  /** One per opening of the panel: what the panel holds lives under it. */
  key: string;
  /** The code folder a press already agreed to, for a scope chosen again: read without another. */
  agreed?: string | null;
}

/** What a finished check holds while the person is on another screen; nothing of it outlives the app's run. */
interface Kept {
  scope: GrayAreaScopePreview;
  snapshot: GrayAreaSnapshot;
  /** The documents as they stood when it was read. */
  revision: string;
  /** This panel's own reviews in the folder it describes. */
  writes: OwnWrites;
  /** What stood before each of those reviews, newest last: Undo leaves the document as it was, so that result shows at once. */
  before: readonly Omit<Kept, 'before'>[];
}

/** This panel's own reviews by document, compared by identity. */
type OwnWrites = Readonly<Record<string, unknown>>;
const areSameWrites = (a: OwnWrites, b: OwnWrites) =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([slug, mark]) => b[slug] === mark);
/** As many reviews as a person takes back one after another; an older one is read again. */
const UNDONE_AT_ONCE = 8;

interface Options {
  /** The panel stands on screen; closed, it reads and keeps nothing more. */
  shown: boolean;
  vaultPath: string | null;
  selection: GrayAreaSelection;
  /** Changes whenever a document of the folder does. */
  revision: string;
  /** Changes whenever this panel's own review mark, or its Undo, wrote a document. */
  ownWrites: OwnWrites;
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
  /** Why there is no answer. */
  const [stop, setStop] = useState<CheckStop | null>(null);
  /** The connected folder, where a person has to choose it once before Atlas may read it. */
  const [access, setAccess] = useState<GrayAreaSourceAccess | null>(null);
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
  const shows = useCallback((next: { stop?: CheckStop; access?: GrayAreaSourceAccess }) => {
    setStop(next.stop ?? null);
    setAccess(next.access ?? null);
  }, []);
  const { projectSlug, uids } = selection;
  const revisionNow = useRef(revision);
  const writesNow = useRef(ownWrites);
  const writingNow = useRef(writing);
  useEffect(() => {
    revisionNow.current = revision;
    writesNow.current = ownWrites;
    writingNow.current = writing;
  }, [ownWrites, revision, writing]);
  /** A write of this panel's own is to be read back once none is under way. */
  const owed = useRef(false);

  /** Reads the code and shows the result, or answers why there is none. */
  const read = useCallback(async (from: GrayAreaScopePreview, ticket: number): Promise<CheckStop | null> => {
    const asOf = revisionNow.current;
    const answer = await readGrayAreaEvidence(vaultPath!, projectSlug, uids, from.bindingDigest);
    if (ticket !== turn.current || answer.kind === 'absent') return null;
    if (answer.kind === 'stopped') return answer.stop;
    const snapshot = answer.value;
    const { writes, before } = latest.current ?? { writes: writesNow.current, before: [] };
    store({ scope: from, snapshot: carryChanges(snapshot, latest.current?.snapshot), revision: asOf, writes, before });
    setStale(false);
    shows({});
    // With the result, or the button that stands beside it is drawn at work for a moment.
    setChecking(false);
    return null;
  }, [projectSlug, shows, store, uids, vaultPath]);

  /** Shows which folder would be read, and goes straight on when `agreed` names it. */
  const open = useCallback(async (agreed: string | null) => {
    if (!vaultPath) return;
    const ticket = ++turn.current;
    if (agreed) setChecking(true);
    const next = await readGrayAreaScope(vaultPath, projectSlug);
    if (ticket !== turn.current) return;
    if (next.kind === 'read' && next.value.kind === 'ready') {
      setScope(next.value);
      shows({});
      const why = next.value.sourcePath === agreed ? await read(next.value, ticket) : null;
      if (ticket !== turn.current) return;
      if (next.value.sourcePath !== agreed || why) store(null);
      if (why) shows({ stop: why });
    } else if (next.kind !== 'absent') {
      store(null);
      shows(next.kind === 'read' ? { access: next.value as GrayAreaSourceAccess } : { stop: next.stop });
    }
    setChecking(false);
  }, [projectSlug, read, shows, store, vaultPath]);

  const agreed = useRef<string | null>(kept?.scope.sourcePath ?? selection.agreed ?? null);
  useEffect(() => {
    if (!latest.current) void open(agreed.current);
    return () => { turn.current += 1; };
  }, [open]);

  const check = useCallback(async () => {
    if (!scope) return;
    agreed.current = scope.sourcePath;
    const ticket = ++turn.current;
    setChecking(true);
    const why = await read(scope, ticket);
    if (ticket !== turn.current) return;
    if (why) { store(null); shows({ stop: why }); }
    setChecking(false);
  }, [read, scope, shows, store]);
  /** Checks once more; a folder the person has not agreed to yet is shown first. */
  const checkAgain = useCallback(() => open(agreed.current), [open]);
  const shownNow = useLatestRef(shown);
  /** Goes on with the folder a press has just connected; a panel closed meanwhile reads nothing. */
  const connected = useCallback((rootPath: string) => {
    if (!shownNow.current) return;
    agreed.current = rootPath;
    void open(rootPath);
  }, [open, shownNow]);
  const agreedFolder = useCallback(() => agreed.current, []);

  /** Reads the result again after this panel's own write; what stands stays on screen meanwhile. */
  const settle = useCallback(() => {
    const from = latest.current?.scope;
    if (!from) return;
    const ticket = ++turn.current;
    const work = read(from, ticket).then((why) => {
      if (!why || ticket !== turn.current) return;
      setChecking(false);
      // Another write went under this reading: both are read back once it has ended.
      if (writingNow.current) owed.current = true;
      else setStale(true);
    });
    settling.current = work;
    void work.finally(() => { if (settling.current === work) settling.current = null; });
  }, [read]);

  /** The result, once more proven against the files; null when they moved on. */
  const current = useCallback(async (): Promise<GrayAreaSnapshot | null> => {
    await settling.current;
    const held = latest.current;
    if (!held || !vaultPath) return null;
    const asOf = revisionNow.current;
    const stands = await checkGrayAreaEvidence(vaultPath, held.snapshot);
    if (stands) {
      const now = latest.current;
      if (now === held && held.revision !== asOf) store({ ...held, revision: asOf });
      return now?.snapshot ?? null;
    }
    if (latest.current === held) setStale(true);
    return null;
  }, [store, vaultPath]);

  // Closing forgot the result (`forget.ts`): a read under way ends unheard, and nothing brings it back.
  useEffect(() => {
    if (shown) return;
    turn.current += 1;
    latest.current = null;
  }, [shown]);

  useLayoutEffect(() => {
    const held = latest.current;
    if (!shown || !held) return;
    const wrote = !areSameWrites(held.writes, ownWrites);
    if (wrote) {
      const at = held.before.findLastIndex((earlier) => areSameWrites(earlier.writes, ownWrites));
      const { before, ...now } = held;
      if (at >= 0) {
        // Undone: the reading of the review it takes back is not waited for. The file holds the same
        // text but is a new one to the check (its inode), so this result is read again as well.
        turn.current += 1;
        settling.current = null;
        store({ ...before[at]!, before: before.slice(0, at) });
        setStale(false);
        setChecking(false);
      } else {
        store({ ...held, writes: ownWrites, before: [...before, now].slice(-UNDONE_AT_ONCE) });
      }
    }
    // The person checks again themselves; what was written meanwhile is then in that reading.
    if (stale) return;
    if (wrote) owed.current = true;
    if (writing) return;
    if (owed.current) {
      owed.current = false;
      settle();
    } else if (held.revision !== revision && !settling.current) {
      void current();
    }
  }, [current, kept, ownWrites, revision, settle, shown, stale, store, writing]);

  const reading = useRef(new Set<string>());
  /** Reads the changed lines of one document's code, once. */
  const readChange = useCallback(async (slug: string) => {
    const snapshot = latest.current?.snapshot;
    const drift = snapshot?.drift.find((row) => row.slug === slug);
    if (!snapshot || !drift || drift.change !== undefined || !vaultPath) return;
    const key = JSON.stringify([slug, drift.documentCommit, drift.sourceCommit]);
    if (reading.current.has(key)) return;
    reading.current.add(key);
    const change = await readGrayAreaChange(vaultPath, projectSlug, drift);
    reading.current.delete(key);
    const held = latest.current;
    if (!held) return;
    store({
      ...held,
      snapshot: {
        ...held.snapshot,
        drift: held.snapshot.drift.map((row) =>
          row.slug === slug && row.sourceCommit === drift.sourceCommit && row.documentCommit === drift.documentCommit ? { ...row, change } : row),
      },
    });
  }, [projectSlug, store, vaultPath]);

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
    const next = await readGrayAreaScope(vaultPath, projectSlug, { sourcePath: picked, expectedBindingDigest: access.bindingDigest });
    const mismatch = next.kind === 'stopped' && next.stop.why === 'source-selection-mismatch';
    settled(mismatch ? 'sourceSelectionMismatch' : null);
    if (ticket !== turn.current || mismatch || next.kind === 'absent') return;
    if (next.kind === 'stopped') shows({ stop: next.stop });
    else if (next.value.kind === 'needs-access') shows({ access: next.value });
    else {
      setScope(next.value);
      shows({});
    }
  }, [access, projectSlug, shows, vaultPath]);

  return {
    scope, stop, access, checking, checkingFor, stale, sourceSelection,
    snapshot: kept?.snapshot ?? null,
    check, checkAgain, connected, agreedFolder, current, readChange, selectSource,
  };
}

export type GrayAreaCheck = ReturnType<typeof useGrayAreaCheck>;

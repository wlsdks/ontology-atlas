import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { mapSummaryOfOpenVault } from '@/shared/lib/open-vault/tauri-open-vault-tree-facts';
import { contentsOfFolder } from '@/shared/lib/vault-folder/folder-contents';
import type { VaultManifest } from '@/entities/docs-vault';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import { recordLocalFsHandleContents, verifyHandlePermission } from '@/entities/local-fs-handle';
import type { VaultChangeBatch } from '@/shared/lib/vault-folder/vault-change-batch';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { classifyVaultAccessError } from '../vault-opening/classify-vault-access-error';
import { folderIsGone } from '../vault-opening/folder-is-gone';
import { toErrorMessage } from '@/shared/lib/failures/error-message';
import { codedFailure } from '@/shared/lib/failures/failure-code';
import { endLastingFailure, reportLastingFailure, reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import { freshHeartbeat } from '../agent-activity-status';
import { createAdaptivePoller, type PollCadenceConfig } from './poll-cadence';
import { createVaultLoadProgressStore } from '../vault-opening/vault-load-progress';
import { createVaultArrivalStore } from '../vault-opening/vault-arrival';
import { sameSidecarStatuses } from './vault-sidecars';
import { sidecarsNamedBy, VAULT_SIDECARS } from './sidecar-paths';
import { SidecarReadings } from './sidecar-readings';
import {
  FULL_STARTER_SHAPE,
  writeVaultStarter,
  type VaultOpenOptions,
  type VaultOpenResult,
} from './vault-starter';
import { leftOpen } from './left-open';
import { exampleSource, type ExampleOpening, type ExampleSource } from './example-vault';
import { verifyRead } from './vault-handle';
import { emptyState, withArrivedPart, type State, type VaultSessionCore } from './vault-state';
import { carryOldDraftsOf } from './carry-old-drafts-of';
import { useVaultChoice } from './use-vault-choice';
import { useVaultDocWrites } from './use-vault-doc-writes';
import { folderOnDisk, HeldOpen, type HeldFolderState } from '../held-folder/held-open';
import { dotPathsOf } from '../held-folder/dot-paths';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';

/** Throttle: every quick trip to an IDE and back would otherwise flash the UI. */
const AUTO_REFRESH_DEBOUNCE_MS = 2000;

/** Network drives, a watcher that failed to start, and events the OS dropped. */
const SAFETY_POLL: PollCadenceConfig = { burstMs: 60_000, idleMs: 60_000, burstWindowMs: 0 };
/**
 * How often the open folder's path alone is asked for. The watcher passes over an event for the
 * folder itself, and none comes when a folder above it is moved or its disk is taken out.
 */
const FOLDER_PLACE_POLL: PollCadenceConfig = { burstMs: 5_000, idleMs: 5_000, burstWindowMs: 0 };
const HEARTBEAT_STALE_MARGIN_MS = 1000;
/**
 * How long a re-read of the open folder waits for Rust's next revision when a write went around
 * Rust: the watcher's 500 ms debounce plus the read. A write that changed no row brings none, and
 * the wait ends here.
 */
const NEXT_REVISION_WAIT_MS = 1500;

/** The open Rust holds for this window, and the folder handle it was asked for. */
interface WindowOpen {
  /** `null` for the bundled example, which has no folder. */
  handle: FileSystemDirectoryHandle | null;
  open: HeldOpen;
  /** Rust let the folder's rows go when it was gone, so they are read again once it is back. */
  lost?: boolean;
  /** Ends a first read still waiting, so the load awaiting it returns. */
  abandon(): void;
}

/** Waits for a comparison with the disk; one that fails goes to the app's log once, until one succeeds. */
function folderCheck(handle: FileSystemDirectoryHandle, reading: Promise<void>): Promise<void> {
  const subject = `folder-check:${getTauriVaultRootPath(handle) ?? handle.name}`;
  return reading.then(() => endLastingFailure(subject), (error: unknown) => reportLastingFailure(subject, error));
}

/** @internal — mount through `LocalVaultProvider`, read through `useLocalVaultState` and `useLocalVaultActions`; one instance keeps IDB rehydration, the open Rust holds and sidecar reads from running per consumer. */
/** `pickerTitle` heads the system window of `open`; `LocalVaultProvider` gives it in the reader's language. */
export function useLocalVaultInternal({ pickerTitle = '' }: { pickerTitle?: string } = {}) {
  // Start 'idle' on both server and client, so hydration matches.
  const [state, setState] = useState<State>(() => emptyState('idle'));
  const stateRef = useLatestRef(state);
  /** The launch stopped at the chooser on purpose (two or more folders are known); not a failure, and 'idle' alone would read as no folder chosen. */
  const [awaitingVaultChoice, setAwaitingVaultChoice] = useState(false);

  /** The open folder, while nothing stands at its path. Its screens, and the words typed in them, stay. */
  const [goneHandle, setGoneHandle] = useState<FileSystemDirectoryHandle | null>(null);
  /** The recent record's facts last written for the open folder, so a change rewrites them only when they differ. */
  const writtenContentsRef = useRef<string | null>(null);
  const windowOpenRef = useRef<WindowOpen | null>(null);
  /** Writes nothing of a revision another has replaced by the time its picture is drawn. */
  const writeFolderContents = useCallback(async (held: HeldFolderState) => {
    const { identity, manifest } = held;
    if (!identity) return;
    const mapSummary = await mapSummaryOfOpenVault(identity);
    if (windowOpenRef.current?.open.held()?.identity !== identity) return;
    const contents = { ...contentsOfFolder(manifest), mapSummary };
    const key = JSON.stringify(contents);
    if (key === writtenContentsRef.current) return;
    writtenContentsRef.current = key;
    await recordLocalFsHandleContents(contents);
  }, []);

  const heldIdentity = useCallback(() => windowOpenRef.current?.open.held()?.identity ?? null, []);
  /** `useVaultDocWrites`' own, which is made after the open that calls it. */
  const markSelfWriteRef = useRef<(slug: string) => void>(() => undefined);
  const [sidecarReadings] = useState(() => new SidecarReadings());
  const vaultReadSessionRef = useRef<{ handle: FileSystemDirectoryHandle | null }>({ handle: null });
  const loadSequenceRef = useRef(0);
  const pickerSequenceRef = useRef(0);
  const mountedRef = useRef(true);
  const [loadProgressStore] = useState(createVaultLoadProgressStore);
  const [arrivalStore] = useState(createVaultArrivalStore<VaultManifest>);
  const arrivingTotal = state.status === 'loading' ? state.partialTotal : 0;
  useEffect(() => {
    if (arrivingTotal === 0) arrivalStore.set(null);
  }, [arrivalStore, arrivingTotal]);
  const closeWindowOpen = useCallback(() => {
    const current = windowOpenRef.current;
    windowOpenRef.current = null;
    current?.open.close();
    current?.abandon();
  }, []);
  const beginVaultReadSession = useCallback((handle: FileSystemDirectoryHandle | null) => {
    const session = { handle };
    vaultReadSessionRef.current = session;
    loadProgressStore.set(null);
    if (!handle || windowOpenRef.current?.handle !== handle) closeWindowOpen();
    return session;
  }, [closeWindowOpen, loadProgressStore]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      pickerSequenceRef.current += 1;
      // The bundled example has no handle, and opens by its own press.
      leftOpen.note(windowOpenRef.current?.handle != null);
      beginVaultReadSession(null);
    };
  }, [beginVaultReadSession]);

  /** The error state for a folder that could not be read; `error` keeps its cause string. */
  const failedState = useCallback((handle: FileSystemDirectoryHandle, error: unknown): State => ({
    ...emptyState('error'),
    handle,
    // `toErrorMessage` keeps the cause string (Tauri rejects with a string); empty stays null
    // so the picker's `errorFallback` fills it.
    errorMessage: toErrorMessage(error),
    // A refusal by the operating system is not the same event as a broken folder, and sending
    // somebody to System Settings to fix a folder that is simply gone would be worse than vague.
    errorCode: classifyVaultAccessError(error) === 'permission-denied' ? 'permission-denied' : 'access-failed',
  }), []);

  /**
   * Asks Rust to open `handle` in this window and resolves with its first whole revision. Rows of
   * a first read that is still going on are shown as they arrive; every later revision, from the
   * watcher or a folder sent again, replaces the screen's manifest in place.
   */
  const readFolder = useCallback((
    handle: FileSystemDirectoryHandle,
    isCurrent: () => boolean,
    onArrived: (() => void) | null,
    picked: string | null,
  ): Promise<HeldFolderState> => {
    const rootPath = getTauriVaultRootPath(handle);
    if (!rootPath) return Promise.reject(codedFailure('no-runtime'));
    closeWindowOpen();
    let total = 0;
    let first: { resolve(held: HeldFolderState): void; reject(error: unknown): void } | null = null;
    const opened = new Promise<HeldFolderState>((resolve, reject) => {
      first = { resolve, reject };
    });
    const open = new HeldOpen(folderOnDisk(handle, rootPath, picked), {
      progress: (progress) => {
        total = progress.total;
        if (first && isCurrent()) loadProgressStore.set(progress);
      },
      arriving: (held) => {
        if (!first || !onArrived || !isCurrent()) return;
        onArrived();
        arrivalStore.set(held.manifest);
        setState((s) => withArrivedPart(s, Math.max(total, 1)));
      },
      settled: (held, ownWrites) => {
        if (first) {
          const settle = first;
          first = null;
          settle.resolve(held);
          return;
        }
        if (windowOpenRef.current?.open !== open) return;
        // With the revision that shows them, so the notice of outside changes never sees one unmarked.
        for (const slug of ownWrites) markSelfWriteRef.current(slug);
        setState((s) => s.handle !== handle || s.manifestHandle !== handle ? s : {
          ...s,
          manifest: held.manifest,
          fileHandles: held.fileHandles,
          imageHandles: held.imageHandles,
          sourceHandles: held.sourceHandles,
          lastLoadedAt: Date.now(),
        });
        /* A rename or move keeps the count but redraws the map: compared whole, written when it differs. */
        // Unwritten, the chooser's counts stay as they were; the app log keeps why.
        writeFolderContents(held).catch((error: unknown) => reportWebviewError('unhandledrejection', error));
      },
      failed: (failure) => {
        if (first) {
          const settle = first;
          first = null;
          settle.reject(codedFailure(failure));
          return;
        }
        const current = windowOpenRef.current;
        if (current?.open !== open) return;
        if (failure === 'folder-gone') {
          current.lost = true;
          setGoneHandle(handle);
          return;
        }
        closeWindowOpen();
        setState((s) => (s.handle === handle ? failedState(handle, codedFailure(failure)) : s));
      },
    });
    windowOpenRef.current = {
      handle,
      open,
      abandon: () => {
        if (!first) return;
        const settle = first;
        first = null;
        settle.reject(codedFailure('cancelled'));
      },
    };
    open.start().catch((error: unknown) => {
      if (!first) return;
      const settle = first;
      first = null;
      settle.reject(error);
    });
    return opened;
  }, [arrivalStore, closeWindowOpen, failedState, loadProgressStore, writeFolderContents]);

  /**
   * Asks Rust to open the bundled example's files in this window and resolves with its one
   * revision: the example has no folder, so nothing watches it or changes it after.
   */
  const readExample = useCallback((source: ExampleSource): Promise<HeldFolderState> => {
    closeWindowOpen();
    return new Promise<HeldFolderState>((resolve, reject) => {
      let waiting = true;
      const settle = (done: () => void) => {
        if (!waiting) return;
        waiting = false;
        done();
      };
      const open = new HeldOpen(exampleSource(source), {
        progress: () => undefined,
        arriving: () => undefined,
        settled: (held) => settle(() => resolve(held)),
        failed: (failure) => settle(() => reject(codedFailure(failure))),
      });
      windowOpenRef.current = { handle: null, open, abandon: () => settle(() => reject(codedFailure('cancelled'))) };
      open.start().catch((error: unknown) => settle(() => reject(error)));
    });
  }, [closeWindowOpen]);

  const load = useCallback(async (
    handle: FileSystemDirectoryHandle,
    options: VaultOpenOptions & { before?: OpenVaultIdentity | null; isWrittenHere?: boolean } = {},
  ): Promise<Omit<VaultOpenResult, 'opened'> | null> => {
    const session = vaultReadSessionRef.current;
    if (!mountedRef.current || session.handle !== handle) return null;
    const sequence = ++loadSequenceRef.current;
    const isCurrent = () => mountedRef.current && vaultReadSessionRef.current === session &&
      session.handle === handle && loadSequenceRef.current === sequence;
    // Any folder being opened ends the choosing state, whichever door it came through; clearing it here is why a new
    // door cannot forget to.
    setAwaitingVaultChoice(false);
    const held = windowOpenRef.current;
    const live = stateRef.current;
    /*
     * Re-reading the folder Rust holds is not opening it: Rust tells what changed, so this waits
     * for that revision, which a save made in Rust sent before it answered, and the screen keeps
     * its frame meanwhile. A note the page wrote whole is told by nobody before the watcher, so
     * Rust is asked to look; an ask that fails leaves the wait for the watcher.
     */
    if (held && held.handle === handle && held.open.held() && live.manifestHandle === handle && !options.starter) {
      if (options.isWrittenHere) await folderCheck(handle, held.open.check(NEXT_REVISION_WAIT_MS));
      await held.open.pastRevision(options.before === undefined ? heldIdentity() : options.before, NEXT_REVISION_WAIT_MS);
      if (!isCurrent()) return null;
      const reading = await sidecarReadings.read(handle, VAULT_SIDECARS);
      if (!isCurrent()) return null;
      const sidecars = reading.take();
      setState((s) => (s.handle === handle ? { ...s, ...sidecars, lastLoadedAt: Date.now() } : s));
      return { starterWritten: 0, starterError: null };
    }
    let arrivedPart = false;
    setState((s) => {
      // The example is replaced whole: nothing of it reads as the opening folder's.
      if (s.example) return { ...emptyState('loading'), handle };
      const cleared = { ...s, handle, errorMessage: null, errorCode: null, partialTotal: 0 };
      return s.status === 'loaded' && s.handle === handle ? cleared : { ...cleared, status: 'loading' };
    });
    try {
      // A folder already on screen keeps its frame while it is read again; only a new one arrives in parts.
      const onArrived = live.manifestHandle === handle ? null : () => {
        arrivedPart = true;
      };
      /*
       * The sidecar files are read while Rust reads the notes, so the screen is set once the rows are
       * whole. A starter changes the folder first, so it reads them after. A failure surfaces below.
       */
      const sidecarsDuringRead = options.starter ? null : sidecarReadings.read(handle, VAULT_SIDECARS).then(
        (reading) => ({ reading }),
        (error: unknown) => ({ error }),
      );
      let result = await readFolder(handle, isCurrent, onArrived, options.picked ?? null);
      if (!isCurrent()) return null;
      /*
       * A creation door's starter is written here, as part of the open, so the map is never drawn
       * empty. Only into a folder with no documents; a failure is handed back, not thrown.
       */
      let starterWritten = 0;
      let starterError: unknown = null;
      if (options.starter && result.manifest.docs.length === 0) {
        try {
          const permission = await verifyHandlePermission(handle, 'readwrite', { ask: true });
          if (!isCurrent()) return null;
          if (permission !== 'granted') {
            throw codedFailure('permission-denied');
          }
          const written = await writeVaultStarter(
            handle,
            options.starter.locale,
            options.starter.shape ?? FULL_STARTER_SHAPE,
          );
          starterWritten = written.created;
          starterError = written.firstFailure;
        } catch (error) {
          starterError = error;
        }
        if (!isCurrent()) return null;
        // Read again what actually landed, a partial starter included: the screen shows the disk.
        result = await readFolder(handle, isCurrent, null, null);
        if (!isCurrent()) return null;
      }
      const sidecars = sidecarsDuringRead ? await sidecarsDuringRead : { reading: await sidecarReadings.read(handle, VAULT_SIDECARS) };
      if ('error' in sidecars) throw sidecars.error;
      if (!isCurrent()) return null;
      const statuses = sidecars.reading.take();
      const current = windowOpenRef.current?.open.held() ?? result;
      loadProgressStore.set(null);
      const loaded = (before: State): State => ({
        ...before,
        ...statuses,
        status: 'loaded',
        handle,
        manifest: current.manifest,
        fileHandles: current.fileHandles,
        imageHandles: current.imageHandles,
        sourceHandles: current.sourceHandles,
        errorMessage: null,
        errorCode: null,
        lastLoadedAt: Date.now(),
        manifestHandle: handle,
        partialTotal: 0,
        example: false,
        isNewlyMade: starterWritten > 0,
        isOrganizationChosen: options.starter?.shape?.organization === true && !contentsOfFolder(current.manifest).shape.organization,
      });
      setGoneHandle(null);
      carryOldDraftsOf(handle, current.fileHandles);
      if (arrivedPart) startTransition(() => setState(loaded));
      else setState(loaded);
      writtenContentsRef.current = null;
      // The folder stays open and the chooser's row keeps what it had; the app log keeps why.
      writeFolderContents(current).catch((error: unknown) => reportWebviewError('unhandledrejection', error));
      return { starterWritten, starterError };
    } catch (error) {
      if (!isCurrent()) return null;
      closeWindowOpen();
      loadProgressStore.set(null);
      setState(failedState(handle, error));
      return null;
    }
  }, [closeWindowOpen, failedState, heldIdentity, loadProgressStore, readFolder, sidecarReadings, stateRef, writeFolderContents]);

  /** Looks whether the open folder still stands where it was opened, and keeps the answer. */
  const lookForFolder = useCallback(async (handle: FileSystemDirectoryHandle): Promise<boolean> => {
    const gone = await folderIsGone(handle);
    if (mountedRef.current && vaultReadSessionRef.current.handle === handle) setGoneHandle(gone ? handle : null);
    return gone;
  }, []);

  const loadedHandle = state.status === 'loaded' ? state.handle : null;
  /**
   * Reads the sidecars again and has Rust compare the folder with the disk, file by file against
   * the versions it holds since the open, for a change its watcher never told. `true` when one came.
   */
  const checkWithDisk = useCallback(async (handle: FileSystemDirectoryHandle): Promise<boolean> => {
    if (await lookForFolder(handle)) return false;
    const session = vaultReadSessionRef.current;
    const isCurrent = () => mountedRef.current && vaultReadSessionRef.current === session && session.handle === handle;
    if (!isCurrent()) return false;
    const before = heldIdentity();
    const held = windowOpenRef.current;
    // A check that fails leaves the revision as it was, which the compare below reads as unchanged.
    if (held?.handle === handle) {
      const reading = held.lost
        ? held.open.readAgain(NEXT_REVISION_WAIT_MS).then(() => {
            // No revision after the one before: the read failed again, or is not through yet.
            held.lost = heldIdentity()?.revision === before?.revision;
          })
        : held.open.check(NEXT_REVISION_WAIT_MS);
      await folderCheck(handle, reading);
    }
    if (!isCurrent()) return false;
    const changed = heldIdentity()?.revision !== before?.revision;
    const reading = await sidecarReadings.read(handle, VAULT_SIDECARS);
    if (!isCurrent()) return false;
    const sidecars = reading.take();
    // State changes only when a sidecar did, or every check re-renders the whole app.
    setState((s) => {
      if (!isCurrent()) return s;
      return sameSidecarStatuses(s, sidecars) ? s : { ...s, ...sidecars, lastLoadedAt: Date.now() };
    });
    return changed;
  }, [heldIdentity, lookForFolder, sidecarReadings]);

  const refresh = useCallback(async () => {
    const handle = stateRef.current.handle;
    if (!handle) return;
    if (windowOpenRef.current?.handle !== handle || !windowOpenRef.current.open.held()) {
      await load(handle);
      return;
    }
    await checkWithDisk(handle);
  }, [checkWithDisk, stateRef, load]);

  const autoRefreshRef = useRef<{
    lastAt: number;
    timer: CancelDelay | null;
  }>({ lastAt: 0, timer: null });
  const syncWithDisk = useCallback(
    async (): Promise<boolean> => (loadedHandle ? checkWithDisk(loadedHandle) : false),
    [checkWithDisk, loadedHandle],
  );
  /**
   * One `vault-changed` batch. Rust's own watcher already hands every note, source and image to
   * the open it holds, so the page reads again only the hidden files its screens show; a batch
   * that is not the whole story is checked against the disk.
   */
  const applyVaultChangeBatch = useCallback(async (batch: VaultChangeBatch, watched: FileSystemDirectoryHandle): Promise<void> => {
    if (!loadedHandle || watched !== loadedHandle) return;
    const handle = loadedHandle;
    if (batch.rescan) {
      await checkWithDisk(handle);
      return;
    }
    const named = sidecarsNamedBy(dotPathsOf(batch.changes));
    if (named.length === 0) return;
    const session = vaultReadSessionRef.current;
    const reading = await sidecarReadings.read(handle, named);
    if (!mountedRef.current || vaultReadSessionRef.current !== session) return;
    const sidecars = reading.take();
    setState((s) => (s.handle === handle ? { ...s, ...sidecars, lastLoadedAt: Date.now() } : s));
  }, [checkWithDisk, loadedHandle, sidecarReadings]);

  useEffect(() => {
    if (!loadedHandle) return;
    const tracker = autoRefreshRef.current;
    const fire = () => {
      const now = Date.now();
      const last = tracker.lastAt;
      if (now - last < AUTO_REFRESH_DEBOUNCE_MS) {
        tracker.timer?.();
        tracker.timer = pollAgain(() => {
          tracker.lastAt = Date.now();
          void syncWithDisk();
        }, AUTO_REFRESH_DEBOUNCE_MS - (now - last));
        return;
      }
      tracker.lastAt = now;
      void syncWithDisk();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') fire();
    };
    window.addEventListener('focus', fire);
    document.addEventListener('visibilitychange', onVisibility);

    // The app's watcher reports changes at once; this slow poll catches what a watcher cannot see.
    const poller = createAdaptivePoller({ poll: syncWithDisk, config: SAFETY_POLL });
    const onVisibilityForPoll = () => {
      if (document.visibilityState === 'visible') poller.start();
      else poller.stop();
    };
    if (document.visibilityState === 'visible') poller.start();
    document.addEventListener('visibilitychange', onVisibilityForPoll);

    return () => {
      window.removeEventListener('focus', fire);
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('visibilitychange', onVisibilityForPoll);
      poller.stop();
      if (tracker.timer) {
        tracker.timer?.();
        tracker.timer = null;
      }
    };
  }, [loadedHandle, syncWithDisk]);

  const folderGone = loadedHandle !== null && goneHandle === loadedHandle;
  useEffect(() => {
    if (!loadedHandle) return;
    const lookWhileSeen = async () => (document.visibilityState === 'visible' ? lookForFolder(loadedHandle) : false);
    const poller = createAdaptivePoller({ poll: folderGone ? syncWithDisk : lookWhileSeen, config: FOLDER_PLACE_POLL });
    poller.start();
    return () => poller.stop();
  }, [folderGone, loadedHandle, lookForFolder, syncWithDisk]);
  useEffect(() => {
    if (!folderGone) return;
    // Git's answers of the time without a folder stand until the next look, and an unchanged folder brings none.
    return () => void lookAtGitAgain();
  }, [folderGone]);

  const staleAt = freshHeartbeat(state.agentActivityStatus)?.staleAt ?? null;
  useEffect(() => {
    if (!staleAt) return;
    const wait = Date.parse(staleAt) + HEARTBEAT_STALE_MARGIN_MS - Date.now();
    const timer = pollAgain(() => void syncWithDisk(), Math.max(0, wait));
    return () => timer();
  }, [staleAt, syncWithDisk]);

  const requestPermission = useCallback(async () => {
    const handle = stateRef.current.handle;
    const session = vaultReadSessionRef.current;
    const isCurrent = () => mountedRef.current && vaultReadSessionRef.current === session && session.handle === handle;
    if (!handle || !isCurrent()) return;
    const result = await verifyRead(handle, true);
    if (!isCurrent()) return;
    if (result === 'granted') {
      await load(handle);
    } else {
      setState((s) => ({ ...s, status: 'permission-needed' }));
    }
  }, [stateRef, load]);

  /**
   * Opens the bundled example in memory, read only: no folder, so no picker, no recent-folder
   * record, no watcher and no IndexedDB write. Closing it, or opening a folder, drops it whole.
   */
  /*
   * Called on the press with the example still being fetched: a folder the person chooses after
   * the press wins, so the example opens only if no later pick or open was issued meanwhile.
   */
  const openExample = useCallback(async (pending: Promise<ExampleSource | null>): Promise<ExampleOpening> => {
    pickerSequenceRef.current += 1;
    const pressed = pickerSequenceRef.current;
    const source = await pending;
    if (!mountedRef.current || pickerSequenceRef.current !== pressed) return 'superseded';
    if (!source) return 'missing';
    beginVaultReadSession(null);
    // The door words an unread example as failed and offers Try again, as it does for a failed fetch.
    const held = await readExample(source).catch((error: unknown) => {
      reportWebviewError('unhandledrejection', error);
      return null;
    });
    if (!mountedRef.current || pickerSequenceRef.current !== pressed) return 'superseded';
    if (!held) return 'missing';
    setAwaitingVaultChoice(false);
    setState({
      ...emptyState('loaded'),
      manifest: held.manifest,
      fileHandles: held.fileHandles,
      imageHandles: held.imageHandles,
      sourceHandles: held.sourceHandles,
      lastLoadedAt: Date.now(),
      example: true,
    });
    return 'opened';
  }, [beginVaultReadSession, readExample]);

  const core: VaultSessionCore = {
    setState,
    stateRef,
    setAwaitingVaultChoice,
    sidecarReadings,
    vaultReadSessionRef,
    pickerSequenceRef,
    mountedRef,
    beginVaultReadSession,
    heldIdentity,
    load,
  };
  const {
    selfEditTimestamps,
    markSelfWrite,
    unmarkSelfWrite,
    consumeSelfWrittenSlugs,
    consumeReportedConflicts,
    saveDoc,
    saveDocBody,
    createDoc,
    createNodeDoc,
    deleteDoc,
    renameDoc,
    previewKindChange,
    scaffoldOntology,
    ensureAgentConfigs,
    disconnectMcpJson,
    updateFrontmatter,
    reclassifyDoc,
  } = useVaultDocWrites(core, state.handle, lookForFolder);
  useEffect(() => {
    markSelfWriteRef.current = markSelfWrite;
  }, [markSelfWrite]);
  const {
    restoreAttempted,
    storedVaultRecord,
    openedInsidePickedFolder,
    setOpenedInsidePickedFolder,
    pickedCodeProject,
    dismissPickedCodeProject,
    askForMapIn,
    pickedProjects,
    dismissPickedProjects,
    chooseProjects,
    openAt,
    recentVaults,
    readListedPictures,
    open,
    openRecent,
    tellRemovals,
    forgetRecent,
    close,
  } = useVaultChoice({ ...core, pickerTitle });

  return {
    status: state.status,
    handle: state.handle,
    /**
     * The folder whose contents are on screen: the one read whole, or the one arriving in parts. While
     * a switch reads the next folder before its first part, this is still the one drawn.
     */
    shownHandle: state.manifestHandle ?? (arrivingTotal > 0 ? state.handle : null),
    manifest: state.manifest,
    agentConfigStatus: state.agentConfigStatus,
    agentActivityStatus: state.agentActivityStatus,
    agentActivityLog: state.agentActivityLog,
    agentWork: state.agentWork,
    mapAnalysisRecord: state.mapAnalysisRecord,
    /** The bundled example is open, read only; see `openExample`. */
    example: state.example,
    isNewlyMade: state.isNewlyMade,
    isOrganizationChosen: state.isOrganizationChosen,
    recentVaults,
    awaitingVaultChoice,
    storedVaultRecord,
    fileHandles: state.fileHandles,
    imageHandles: state.imageHandles,
    sourceHandles: state.sourceHandles,
    /** Nothing stands at the open folder's path now: what is on screen is what was last read of it. */
    folderGone,
    errorMessage: state.errorMessage,
    errorCode: state.errorCode,
    lastLoadedAt: state.lastLoadedAt,
    /** True for a re-read of the same folder (save, focus rescan), false while switching folders; consumers branch on this, not on `status`, so a save does not blank the screen. */
    isReloadingSameVault:
      state.status === 'loading' &&
      state.manifest !== null &&
      state.manifestHandle === state.handle,
    partialTotal: arrivingTotal,
    loadProgressStore,
    arrivalStore,
    restoreAttempted,
    openedInsidePickedFolder,
    dismissOpenedInsideNotice: () => setOpenedInsidePickedFolder(null),
    pickedCodeProject,
    dismissPickedCodeProject,
    askForMapIn,
    pickedProjects,
    dismissPickedProjects,
    chooseProjects,
    openAt,
    open,
    openRecent,
    openExample,
    readListedPictures,
    tellRemovals,
    forgetRecent,
    close,
    refresh,
    syncWithDisk,
    applyVaultChangeBatch,
    requestPermission,
    saveDoc,
    saveDocBody,
    createDoc,
    createNodeDoc,
    deleteDoc,
    renameDoc,
    previewKindChange,
    scaffoldOntology,
    ensureAgentConfigs,
    disconnectMcpJson,
    updateFrontmatter,
    reclassifyDoc,
    markSelfWrite,
    unmarkSelfWrite,
    consumeSelfWrittenSlugs,
    consumeReportedConflicts,
    selfEditTimestamps,
  };
}

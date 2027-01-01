import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CURRENT_LOCAL_FS_HANDLE_ID,
  deleteLocalFsHandle,
  forgetRecentLocalFsHandle,
  getLocalFsHandle,
  listRecentLocalFsHandles,
  putLocalFsHandle,
  touchLocalFsHandle,
  type LocalFsHandleRecord,
} from '@/entities/local-fs-handle';
import type { RemovalsTold } from '@/shared/contract/vault';
import type { RecordedFolderContents } from '@/shared/lib/vault-folder/folder-contents';
import { pickProjectsFolder, type PickedProjects } from '@/shared/lib/projects-folder/tauri-projects-folder';
import { folderDock, forgetChatDraft } from '@/shared/lib/agent-chat/chat-drafts';
import { NO_AGENT_WORK } from '@/shared/lib/agent-activity/agent-work';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import {
  pickTauriVaultDirectory,
  vaultRootRejectionReason,
} from '@/shared/lib/vault-folder/native-vault/tauri-vault-location';
import { createTauriVaultHandle } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';
import {
  getTauriVaultRootPath,
} from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { classifyVaultAccessError, isMissingFolderError } from '../vault-opening/classify-vault-access-error';
import { folderIsGone } from '../vault-opening/folder-is-gone';
import { toErrorMessage } from '@/shared/lib/failures/error-message';
import { isPickerAbort } from '@/shared/lib/failures/picker-abort';
import { askRemovals, forgetVaultIndex } from '@/shared/lib/vault-folder/vault-index/tauri-vault-index';
import { vaultVectorSource } from '@/shared/lib/vault-folder/vault-vectors/vault-vector-source';
import { NO_AGENT_ACTIVITY } from '../agent-activity-status';
import { ABSENT_MAP_ANALYSIS_RECORD } from '@/shared/lib/vault-folder/native-vault/tauri-map-analysis-record';
import {
  resolveVaultHandle,
  savedNameOf,
  tauriVaultRecordResolves,
  verifyRead,
} from './vault-handle';
import { windowReturns } from '@/shared/lib/desktop-shell/window-returns';
import { launchFolderPreference, launchStopsAtChooser } from '@/shared/lib/preferences/launch-folder-preference';
import { leftOpen } from './left-open';
import { foldersOf, listFolders, pathsOf, recordsOf } from './rows-by-choice';
import { FoldersNotForgotten, leftOver } from './folders-not-forgotten';
import { FULL_STARTER_SHAPE, NOT_OPENED, type VaultOpenOptions, type VaultOpenResult } from './vault-starter';
import { emptyState, type VaultSessionCore } from './vault-state';
import { readListedFolder } from '@/shared/lib/open-vault/tauri-open-vault-tree-facts';
import { readListedFolderPictures, waitForPageIdle } from '../listed-folder-pictures/read-listed-folder-pictures';
import { hasUnsavedText, leaveUnsavedText } from '@/shared/lib/navigation/unsaved-text';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { ABSENT_AGENT_ACTIVITY_LOG } from '@/shared/lib/agent-activity/agent-activity-log';
import { type FirstMapAsked, projectAroundMap } from '@/shared/lib/vault-folder/project-vault-dir';

/** What the door hands the idle read of its listed folders. */
export interface ListedFolderPictureRequest {
  /** Aborted when the person acts or the door leaves. */
  signal: AbortSignal;
  /** Whether a row answered as present and granted; no other folder is read. */
  readable: (record: LocalFsHandleRecord) => boolean;
  /** The path of the folder the stage shows, read first. */
  first: () => string | null;
  /** Writes a read folder's counts and picture beside its listed record. */
  record: (record: LocalFsHandleRecord, contents: RecordedFolderContents) => Promise<void>;
}

export function useVaultChoice({
  setState,
  stateRef,
  setAwaitingVaultChoice,
  vaultReadSessionRef,
  pickerSequenceRef,
  mountedRef,
  beginVaultReadSession,
  load,
  pickerTitle,
}: VaultSessionCore & { pickerTitle: string }) {
  const [restoreAttempted, setRestoreAttempted] = useState(false);
  /**
   * The stored `current` record as read at boot: which folder the last session had open. The
   * chooser marks "last open" from it, since recent-list order moves on a touch or a failed open.
   */
  const [storedVaultRecord, setStoredVaultRecord] = useState<LocalFsHandleRecord | null>(
    null,
  );
  /**
   * Set when "open a folder" opened the map inside the picked folder (`atlas/`); holds the path
   * they picked so the screen can say so. `null` means nothing was substituted.
   */
  const [openedInsidePickedFolder, setOpenedInsidePickedFolder] = useState<string | null>(null);
  /** A picked code folder with no map, waiting for the person to confirm `<project>/atlas`. */
  const [pickedCodeProject, setPickedCodeProject] = useState<FirstMapAsked | null>(null);
  const dismissPickedCodeProject = useCallback(() => setPickedCodeProject(null), []);
  const askForMapIn = useCallback((project: string, by: FirstMapAsked['by']) => setPickedCodeProject({ project, by }), []);
  /** A picked folder that may hold several projects, with the number of its pick: the window asks which to open. */
  const [pickedProjects, setPickedProjects] = useState<(PickedProjects & { pick: number }) | null>(null);
  const dismissPickedProjects = useCallback(() => setPickedProjects(null), []);
  const [recentVaults, setRecentVaults] = useState<LocalFsHandleRecord[]>([]);

  const refreshRecentVaults = useCallback(async () => {
    setRecentVaults(await listFolders());
  }, []);

  const recentVaultsRef = useLatestRef(recentVaults);
  /** Listed folders read or refused this session, so a door shown again does not repeat the work. */
  const pictureAttemptsRef = useRef(new Set<string>());
  /**
   * While the door waits, reads the listed folders that have no map picture yet (frontmatter
   * only, one folder at a time) and writes each one's counts and picture as it lands. Any open
   * ends it, through the picker sequence and the read session, as well as `signal`.
   */
  const readListedPictures = useCallback(
    async ({ signal, readable, first, record }: ListedFolderPictureRequest) => {
      const pickerSequence = pickerSequenceRef.current;
      const session = vaultReadSessionRef.current;
      const stopped = () =>
        signal.aborted || !mountedRef.current || pickerSequenceRef.current !== pickerSequence ||
        vaultReadSessionRef.current !== session;
      await readListedFolderPictures({
        listed: () => recentVaultsRef.current,
        readable,
        first,
        settled: pictureAttemptsRef.current,
        stopped,
        waitForIdle: () => waitForPageIdle(signal),
        readFolder: readListedFolder,
        record,
        refresh: async () => {
          if (!stopped()) await refreshRecentVaults();
        },
      });
    },
    [mountedRef, pickerSequenceRef, recentVaultsRef, refreshRecentVaults, vaultReadSessionRef],
  );

  /**
   * Opens the folder that `choose` answers, which may ask the person. Nothing on screen changes before it
   * answered, and nothing at all where it answers `null`.
   */
  const openChosen = useCallback(async (
    choose: (pick: number) => Promise<{ handle: FileSystemDirectoryHandle; picked: string | null } | null>,
    options: VaultOpenOptions = {},
  ): Promise<VaultOpenResult> => {
    const pickerSequence = ++pickerSequenceRef.current;
    let session = vaultReadSessionRef.current;
    const isCurrent = () => mountedRef.current && pickerSequenceRef.current === pickerSequence &&
      vaultReadSessionRef.current === session;
    try {
      const chosen = await choose(pickerSequence);
      if (!isCurrent()) return NOT_OPENED;
      if (!chosen) return NOT_OPENED;
      const { handle, picked } = chosen;
      /*
       * Picking the project means its map (`resolveVaultHandle`), and the screen says when that is
       * another folder than the picked one. Code with no map opens as it is, but one with a map under another name
       * is asked about first, as it may be a sample; a door that was to make a map in it
       * hands it to the create confirm.
       */
      const wanted = options.starter?.shape ?? FULL_STARTER_SHAPE;
      const forMap = wanted.map && !wanted.organization;
      const resolvedHandle = await resolveVaultHandle(handle, { asksForMap: !forMap ? 'never' : options.starter ? 'always' : 'whereOneStands', followHeldMap: forMap });
      if (!isCurrent()) return NOT_OPENED;
      if (resolvedHandle.codeProjectRoot !== null) {
        setPickedCodeProject({ project: resolvedHandle.codeProjectRoot, by: 'agent' });
        return NOT_OPENED;
      }
      // Another folder replaces every screen, so text nothing else keeps is asked about first.
      if (hasUnsavedText() && !(await leaveUnsavedText())) return NOT_OPENED;
      if (!isCurrent()) return NOT_OPENED;
      setState((s) => ({
        ...s,
        status: 'opening',
        errorMessage: null,
        errorCode: null,
      }));
      session = beginVaultReadSession(handle);
      const openHandle = resolvedHandle.handle;
      session.handle = openHandle;
      setOpenedInsidePickedFolder(resolvedHandle.redirectedFrom);
      const now = Date.now();
      await putLocalFsHandle({
        id: CURRENT_LOCAL_FS_HANDLE_ID,
        handle: openHandle,
        name: savedNameOf(resolvedHandle, openHandle.name),
        createdAt: now,
        lastAccessedAt: now,
      });
      if (!isCurrent()) return NOT_OPENED;
      /*
       * Add to the recent list only after the read succeeds: updating it first removes the
       * first-run surface, so a failed read would leave a silent sample map.
       */
      const loaded = await load(openHandle, { ...options, picked });
      if (!isCurrent()) return NOT_OPENED;
      await refreshRecentVaults();
      if (!isCurrent()) return NOT_OPENED;
      return loaded ? { opened: true, ...loaded } : NOT_OPENED;
    } catch (error) {
      if (!isCurrent()) return NOT_OPENED;
      if (isPickerAbort(error)) return NOT_OPENED;
      // A "cannot be a vault root" rejection is not a failure: the cause string `vault-root-rejected:filesystem-root` would
      // read badly, and "please try again" is false guidance when every retry gives the same result.
      const rejection = vaultRootRejectionReason(error);
      if (rejection) {
        setState((s) => ({
          ...s,
          status: 'error',
          errorMessage: null,
          errorCode: 'root-rejected',
        }));
        return NOT_OPENED;
      }
      // `null` lets `LocalVaultPicker` fall back to `t('errorFallback')`.
      setState((s) => ({
        ...s,
        status: 'error',
        errorMessage: toErrorMessage(error),
        errorCode:
          classifyVaultAccessError(error) === 'permission-denied'
            ? 'permission-denied'
            : 'access-failed',
      }));
      return NOT_OPENED;
    }
  }, [beginVaultReadSession, load, refreshRecentVaults, mountedRef, pickerSequenceRef, setState, vaultReadSessionRef]);

  /**
   * Picks a folder and opens it. `options.starter` is a creation door's request, written before
   * the folder is first shown if it holds no documents. The result says whether each landed.
   */
  const open = useCallback(
    (options: VaultOpenOptions = {}) =>
      openChosen(async (pick) => {
        // `null` outside the app (no runtime to ask) reads as a cancelled picker. The open map stays
        // drawn while the picker is up: nothing has been chosen yet.
        if (!options.starter) {
          const projects = await pickProjectsFolder(pickerTitle);
          if (projects && mountedRef.current && pickerSequenceRef.current === pick) setPickedProjects({ ...projects, pick });
          return null;
        }
        const handle = await pickTauriVaultDirectory(pickerTitle);
        return handle && { handle, picked: getTauriVaultRootPath(handle) ?? null };
      }, options),
    [openChosen, pickerTitle, mountedRef, pickerSequenceRef],
  );

  /** Asks which projects of `folder` to open, which is open already: no panel of the system comes first. */
  const chooseProjects = useCallback((folder: string) => {
    setPickedProjects({ folder, isOpen: false, isAnew: true, pick: ++pickerSequenceRef.current });
  }, [pickerSequenceRef]);

  /** Opens the folder at `path`, which Rust let Atlas open. `isOfChoice`: a project chosen among several, whose permission is kept with that choice. */
  const openAt = useCallback(
    async (path: string, { isOfChoice }: { isOfChoice: boolean }): Promise<VaultOpenResult> => {
      const handle = createTauriVaultHandle(path);
      if (isOfChoice) {
        const press = ++pickerSequenceRef.current;
        const isMissing = await folderIsGone(handle);
        if (!mountedRef.current || pickerSequenceRef.current !== press) return NOT_OPENED;
        // The folder that is open stays open.
        if (isMissing) return { ...NOT_OPENED, refusal: 'path-missing' };
      }
      return openChosen(() => Promise.resolve({ handle, picked: isOfChoice ? null : path }));
    },
    [openChosen, mountedRef, pickerSequenceRef],
  );

  const openRecent = useCallback(
    async (record: LocalFsHandleRecord, options: VaultOpenOptions = {}): Promise<VaultOpenResult> => {
      if (hasUnsavedText() && !(await leaveUnsavedText())) return NOT_OPENED;
      if (!mountedRef.current) return NOT_OPENED;
      const press = ++pickerSequenceRef.current;
      const { status, handle: standing, example } = stateRef.current;
      if (status === 'loaded' && standing && !example) {
        // The folder that is open stays open, with its name and its switcher, when the other cannot be reached.
        const reach = await tauriVaultRecordResolves(record).catch(() => 'ok' as const);
        if (!mountedRef.current || pickerSequenceRef.current !== press) return NOT_OPENED;
        if (reach !== 'ok') return { ...NOT_OPENED, refusal: reach === 'missing' ? 'path-missing' : reach };
      }
      const session = beginVaultReadSession(record.handle);
      const isCurrent = () => mountedRef.current && vaultReadSessionRef.current === session;
      setState((s) => ({
        ...s,
        status: 'opening',
        errorMessage: null,
        errorCode: null,
      }));
      try {
        // Desktop reopens by absolute path with no picker: preflight so a moved or deleted folder
        // classifies as 'path-missing'. A present-but-ungranted vault is 'grant-needed', not a loss.
        const resolution = await tauriVaultRecordResolves(record);
        if (!isCurrent()) return NOT_OPENED;
        if (resolution !== 'ok') {
          setState((s) => ({
            ...s,
            status: 'error',
            errorMessage: null,
            errorCode: resolution === 'missing' ? 'path-missing' : resolution,
          }));
          return NOT_OPENED;
        }
        const resolvedHandle = await resolveVaultHandle(record.handle);
        if (!isCurrent()) return NOT_OPENED;
        session.handle = resolvedHandle.handle;
        setOpenedInsidePickedFolder(resolvedHandle.redirectedFrom);
        const resolvedRootPath = getTauriVaultRootPath(resolvedHandle.handle);
        const now = Date.now();
        const nextRecord: LocalFsHandleRecord = {
          ...record,
          id: CURRENT_LOCAL_FS_HANDLE_ID,
          handle: resolvedHandle.handle,
          name: savedNameOf(resolvedHandle, record.name || resolvedHandle.handle.name),
          desktopRootPath: resolvedRootPath ?? record.desktopRootPath,
          lastAccessedAt: now,
        };
        await putLocalFsHandle(nextRecord);
        if (!isCurrent()) return NOT_OPENED;
        await refreshRecentVaults();
        if (!isCurrent()) return NOT_OPENED;
        const loaded = await load(resolvedHandle.handle, options);
        if (!isCurrent()) return NOT_OPENED;
        return loaded ? { opened: true, ...loaded } : NOT_OPENED;
      } catch (error) {
        if (!isCurrent()) return NOT_OPENED;
        // `toErrorMessage` — a Tauri `invoke` rejects with `Err(String)` as a plain string.
        setState((s) => ({
          ...s,
          status: 'error',
          errorMessage: toErrorMessage(error),
          errorCode:
            classifyVaultAccessError(error) === 'permission-denied'
              ? 'permission-denied'
              : 'access-failed',
        }));
        return NOT_OPENED;
      }
    },
    [beginVaultReadSession, load, refreshRecentVaults, mountedRef, pickerSequenceRef, setState, stateRef, vaultReadSessionRef],
  );

  const close = useCallback(async () => {
    pickerSequenceRef.current += 1;
    const session = beginVaultReadSession(null);
    // The example was never remembered, so closing it forgets nothing.
    if (stateRef.current.example) {
      setState(emptyState('idle'));
      return;
    }
    try {
      await deleteLocalFsHandle();
      await refreshRecentVaults();
    } finally {
      if (mountedRef.current && vaultReadSessionRef.current === session) {
        setState(emptyState('idle'));
      }
    }
  }, [beginVaultReadSession, refreshRecentVaults, mountedRef, pickerSequenceRef, setState, stateRef, vaultReadSessionRef]);

  /** Every folder on the list and the open one: what a removal goes by, and what it says beforehand. */
  const listedPaths = useCallback(async () => {
    const openRoot = stateRef.current.handle ? getTauriVaultRootPath(stateRef.current.handle) : null;
    const known = (await listRecentLocalFsHandles()).map((record) => record.desktopRootPath);
    return [...new Set([openRoot, ...known].flatMap((path) => path ?? []))];
  }, [stateRef]);

  /** What each press that takes one of `removals` off the list would take with it, or `untold`. */
  const tellRemovals = useCallback(
    async (removals: readonly (readonly LocalFsHandleRecord[])[]): Promise<RemovalsTold | 'untold'> =>
      askRemovals(await listedPaths(), removals.map((records) => records.flatMap(pathsOf))),
    [listedPaths],
  );

  /** Stops listing folders as known and deletes what Atlas keeps of them; the folders are never touched. Rust is told which folders stay listed, as one grant may hold several. Every write goes through the store's queue and the list is read back once. Throws `FoldersNotForgotten` with those the app still lists or found no permission of. */
  const forgetRecent = useCallback(
    async (target: LocalFsHandleRecord | readonly LocalFsHandleRecord[]) => {
      const records = ([] as LocalFsHandleRecord[]).concat(target);
      const unopened = stateRef.current.status === 'error' ? stateRef.current.handle : null;
      const unopenedRoot = unopened ? getTauriVaultRootPath(unopened) : null;
      const forgotten: LocalFsHandleRecord[] = [];
      const listed = { onNewerList: [] as LocalFsHandleRecord[], others: [] as LocalFsHandleRecord[], permissionNotFound: [] as LocalFsHandleRecord[] };
      const isGone = (path: string) => forgotten.some((record) => record.desktopRootPath === path);
      for (const record of records) {
        // The app's search index holds the folder's words; it goes with the folder's place in the list.
        const paths = recordsOf(record).flatMap(({ desktopRootPath }) => desktopRootPath ?? []);
        if (record.desktopRootPath) {
          try {
            const staying = (await listedPaths()).filter((path) => !paths.includes(path) && !isGone(path));
            // The choice of several goes with what Atlas keeps of each of them.
            for (const folder of record.choice ? foldersOf(record) : [record.desktopRootPath]) await forgetVaultIndex(folder, staying);
          } catch (error) {
            // A choice opens its projects at the next launch, so its row stays wherever it may still be there.
            const where = leftOver(error) ?? (record.choice ? 'others' : null);
            if (where) listed[where].push(record);
            // A folder whose permission is nowhere to be found leaves the list all the same.
            if (where && where !== 'permissionNotFound') continue;
            // A refused delete leaves a cache the two-week sweep removes; the list still lets go,
            // and the app log says which index stayed.
            if (!where) reportWebviewError('unhandledrejection', error);
          }
          // Search by meaning lives beside the index; its stored choice goes with the folder too.
          for (const path of paths) {
            vaultVectorSource.clear(path);
            forgetChatDraft(folderDock(path));
          }
        }
        for (const one of recordsOf(record)) {
          await forgetRecentLocalFsHandle(one);
          forgotten.push(one);
        }
      }
      // A folder that would not open and is now forgotten is no longer the one to restore: kept, every
      // launch would report it missing with nothing left in the list to say which folder that is.
      if (unopenedRoot && forgotten.some((record) => record.desktopRootPath === unopenedRoot)) await close();
      else await refreshRecentVaults();
      if (Object.values(listed).some((left) => left.length > 0)) throw new FoldersNotForgotten(listed);
    },
    [close, listedPaths, refreshRecentVaults, stateRef],
  );

  // Once on mount: try to restore the handle from IDB (starting from 'idle' keeps SSR consistent).
  useEffect(() => {
    let cancelled = false;
    let session = vaultReadSessionRef.current;
    const pickerSequence = pickerSequenceRef.current;
    const isCurrent = () => !cancelled && mountedRef.current && vaultReadSessionRef.current === session &&
      pickerSequenceRef.current === pickerSequence;
    (async () => {
      /*
       * Whatever happens, this must end: `RootEntryPage` holds a boot frame until
       * `restoreAttempted` turns true, so the flag is set in `finally` and a failure carries
       * `access-failed` (the code the first-run screen already turns into a sentence).
       */
      const stored = await getLocalFsHandle();
      if (!isCurrent()) return;
      // Read the list here, not via `refreshRecentVaults`: the decision below needs the value.
      const recent = await listFolders();
      if (isCurrent()) {
        setRecentVaults(recent);
        setStoredVaultRecord(stored ?? null);
      }
      if (!stored) {
        return;
      }
      if (!isCurrent()) return;
      /*
       * By default two or more existing folders means the app asks instead of guessing; the launch setting can make
       * it always reopen or always ask. Returning early
       * leaves `status` 'idle' with the stored record untouched; `close()` would delete the `current` record.
       */
      const resolutions = await Promise.all(recent.map(tauriVaultRecordResolves));
      if (!isCurrent()) return;
      // A project and the map made in it later are two rows and one place to go on.
      const existing = new Set(recent.flatMap(({ id, desktopRootPath: path }, at) => (resolutions[at] === 'missing' ? [] : [path ? (projectAroundMap(path) ?? path) : id]))).size;
      if (!windowReturns()?.hadFolder && !leftOpen.read() && launchStopsAtChooser(launchFolderPreference.read(), existing)) {
        setAwaitingVaultChoice(true);
        return;
      }
      // Where the project that was in front is gone, another of those that open with it, so the others are not lost with it.
      const row = recent.find((listed) => listed.choice && pathsOf(listed).includes(stored.desktopRootPath ?? ''));
      const isStoredGone = row !== undefined && (await tauriVaultRecordResolves(stored)) === 'missing';
      if (!isCurrent()) return;
      const record = isStoredGone ? row : stored;
      const storedHandle = record.handle;
      session = beginVaultReadSession(storedHandle);
      const permission = await verifyRead(storedHandle, false);
      if (!isCurrent()) return;
      if (permission === 'granted') {
        const resolution = await tauriVaultRecordResolves(record);
        if (!isCurrent()) return;
        const isOffTheList = !recent.some((listed) => pathsOf(listed).includes(record.desktopRootPath ?? ''));
        if (isOffTheList && (resolution === 'missing' || resolution === 'grant-needed')) {
          // Taken off the list, which takes its permission too, and maybe gone from the disk: no row names it, so it is not restored.
          await deleteLocalFsHandle();
          if (isCurrent()) setStoredVaultRecord(null);
          return;
        }
        if (resolution !== 'ok') {
          if (isCurrent()) {
            setState({
              status: 'error',
              handle: storedHandle,
              manifest: null,
              agentConfigStatus: null,
              agentActivityStatus: NO_AGENT_ACTIVITY,
              agentActivityLog: ABSENT_AGENT_ACTIVITY_LOG,
              agentWork: NO_AGENT_WORK,
              mapAnalysisRecord: ABSENT_MAP_ANALYSIS_RECORD,
              fileHandles: new Map(),
              imageHandles: new Map(),
    sourceHandles: new Map(),
              errorMessage: null,
              errorCode: resolution === 'missing' ? 'path-missing' : resolution,
              lastLoadedAt: null,
              manifestHandle: null,
              partialTotal: 0,
              example: false,
              isNewlyMade: false,
              isOrganizationChosen: false,
            });
          }
          return;
        }
        // The replacement is the one in front from here on, and its facts are written with its own record.
        if (isStoredGone) await putLocalFsHandle({ ...record, id: CURRENT_LOCAL_FS_HANDLE_ID });
        if (!isCurrent()) return;
        /*
         * Stamped only once the folder answers, so a missing folder keeps its real last use. Not
         * awaited: an extra await delays the vault past the map's `?edit=` deeplink consumption.
         */
        void touchLocalFsHandle();
        const resolvedHandle = await resolveVaultHandle(storedHandle);
        if (!isCurrent()) return;
        session.handle = resolvedHandle.handle;
        setOpenedInsidePickedFolder(resolvedHandle.redirectedFrom);
        if (resolvedHandle.redirectedFrom) {
          const now = Date.now();
          await putLocalFsHandle({
            ...record,
            id: CURRENT_LOCAL_FS_HANDLE_ID,
            handle: resolvedHandle.handle,
            name: savedNameOf(resolvedHandle, record.name || resolvedHandle.handle.name),
            desktopRootPath:
              getTauriVaultRootPath(resolvedHandle.handle) ?? record.desktopRootPath,
            lastAccessedAt: now,
          });
          if (!isCurrent()) return;
          await refreshRecentVaults();
          if (!isCurrent()) return;
        }
        await load(resolvedHandle.handle);
      } else {
        setState({
          status: 'permission-needed',
          handle: storedHandle,
          manifest: null,
          agentConfigStatus: null,
          agentActivityStatus: NO_AGENT_ACTIVITY,
          agentActivityLog: ABSENT_AGENT_ACTIVITY_LOG,
          agentWork: NO_AGENT_WORK,
          mapAnalysisRecord: ABSENT_MAP_ANALYSIS_RECORD,
          fileHandles: new Map(),
          imageHandles: new Map(),
    sourceHandles: new Map(),
          errorMessage: null,
          errorCode: null,
          lastLoadedAt: null,
          manifestHandle: null,
          partialTotal: 0,
          example: false,
          isNewlyMade: false,
          isOrganizationChosen: false,
        });
      }
    })()
      .catch((error: unknown) => {
        if (!isCurrent()) return;
        /*
         * A vanished folder on the web arrives as a `NotFoundError` from the File System Access API;
         * read it so both runtimes report `path-missing` instead of `access-failed`.
         */
        const missing = isMissingFolderError(error);
        setState({
          status: 'error',
          handle: null,
          manifest: null,
          agentConfigStatus: null,
          agentActivityStatus: NO_AGENT_ACTIVITY,
          agentActivityLog: ABSENT_AGENT_ACTIVITY_LOG,
          agentWork: NO_AGENT_WORK,
          mapAnalysisRecord: ABSENT_MAP_ANALYSIS_RECORD,
          fileHandles: new Map(),
          imageHandles: new Map(),
    sourceHandles: new Map(),
          // `path-missing` deliberately carries no cause string: the screen owns that sentence.
          errorMessage: missing ? null : error instanceof Error ? error.message : String(error),
          // Every path that can meet a protected folder classifies the same way; otherwise the app
          // says different things about one fact depending on how the person arrived at it.
          errorCode:
            classifyVaultAccessError(error) === 'permission-denied'
              ? 'permission-denied'
              : missing
                ? 'path-missing'
                : 'access-failed',
          lastLoadedAt: null,
          manifestHandle: null,
          partialTotal: 0,
          example: false,
          isNewlyMade: false,
          isOrganizationChosen: false,
        });
      })
      .finally(() => {
        if (!cancelled) setRestoreAttempted(true);
      });
    return () => {
      cancelled = true;
    };
  }, [beginVaultReadSession, load, refreshRecentVaults, mountedRef, pickerSequenceRef, setAwaitingVaultChoice, setState, vaultReadSessionRef]);

  return {
    restoreAttempted,
    storedVaultRecord,
    openedInsidePickedFolder,
    pickedCodeProject,
    dismissPickedCodeProject,
    askForMapIn,
    pickedProjects,
    dismissPickedProjects,
    chooseProjects,
    openAt,
    setOpenedInsidePickedFolder,
    recentVaults,
    readListedPictures,
    open,
    openRecent,
    tellRemovals,
    forgetRecent,
    close,
  };
}

import { useCallback, useEffect, useRef, useState } from 'react';

import {
  nativeOrganizationOverview,
  type OrganizationOverview,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { afterRest, type CancelDelay } from '@/shared/lib/scheduling/delays';

/** Outside the installed app nothing is read: the folder answers as holding nothing. */
const NOTHING_READ: OrganizationOverview = {
  documents: [], accountsDiffer: [], paperOutOfDate: [], secondhand: [], notKnown: [], pastDue: [], workBands: [], unattached: [],
  sourcesUnread: [], problems: [], documentsRead: 0, documentsUnreadable: 0,
};

/** A burst of folder changes (an agent writing several files) is read once, this long after its last change. */
export const OVERVIEW_SETTLE_MS = 300;

/** Today in the person's own calendar, `YYYY-MM-DD`, as the commands take it. */
export function todayStamp(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function readOverview(rootPath: string): Promise<OrganizationOverview | null> {
  return nativeOrganizationOverview(rootPath, todayStamp()).then((overview) => overview ?? NOTHING_READ, () => null);
}

/** The read running for one folder, and the one read every request made meanwhile shares. */
interface FolderReader {
  rootPath: string;
  running: Promise<OrganizationOverview | null> | null;
  queued: Promise<OrganizationOverview | null> | null;
}

/**
 * The open organization folder's overview. A folder is read when it opens; after that a change of
 * `folderStamp` (the manifest) is read once per burst, `OVERVIEW_SETTLE_MS` after its last change,
 * and not at all while `turnRunning`, whose end reads it once through `readNow`. One folder never
 * has two reads in flight: a request while one runs waits for it and starts one more, shared by
 * every request made meanwhile. A re-read keeps the last answer on screen; a read that fails is
 * `failed`, never an empty folder. `readNow` answers `null`, and changes nothing, when another
 * folder opened while it read.
 */
export function useOrganizationOverview(rootPath: string | null, folderStamp: unknown, turnRunning: boolean) {
  const [read, setRead] = useState<{ rootPath: string; overview: OrganizationOverview | null } | null>(null);
  const openRootRef = useRef(rootPath);
  const turnRunningRef = useRef(turnRunning);
  useEffect(() => {
    openRootRef.current = rootPath;
    turnRunningRef.current = turnRunning;
  }, [rootPath, turnRunning]);

  const keep = useCallback((path: string, overview: OrganizationOverview | null) => {
    setRead((last) => (overview === null && last?.rootPath === path && last.overview ? last : { rootPath: path, overview }));
  }, []);

  const readerRef = useRef<FolderReader | null>(null);
  const request = useCallback((path: string): Promise<OrganizationOverview | null> => {
    let reader = readerRef.current;
    if (!reader || reader.rootPath !== path) {
      reader = { rootPath: path, running: null, queued: null };
      readerRef.current = reader;
    }
    const folder = reader;
    const start = () => {
      const running = readOverview(path).then((overview) => {
        if (folder.running === running) folder.running = null;
        if (openRootRef.current === path) keep(path, overview);
        return overview;
      });
      folder.running = running;
      return running;
    };
    if (!folder.running) return start();
    folder.queued ??= folder.running.then(() => {
      folder.queued = null;
      return start();
    });
    return folder.queued;
  }, [keep]);

  const timerRef = useRef<CancelDelay | null>(null);
  const clearTimer = useCallback(() => {
    timerRef.current?.();
    timerRef.current = null;
  }, []);
  useEffect(() => clearTimer, [clearTimer]);

  const readRootRef = useRef<string | null>(null);
  const readStampRef = useRef<unknown>(undefined);
  useEffect(() => {
    if (!rootPath) {
      readRootRef.current = null;
      clearTimer();
      return;
    }
    if (readRootRef.current !== rootPath) {
      readRootRef.current = rootPath;
      readStampRef.current = folderStamp;
      clearTimer();
      void request(rootPath);
      return;
    }
    if (readStampRef.current === folderStamp) return;
    readStampRef.current = folderStamp;
    if (turnRunningRef.current) return;
    clearTimer();
    timerRef.current = afterRest(() => {
      timerRef.current = null;
      void request(rootPath);
    }, OVERVIEW_SETTLE_MS);
  }, [clearTimer, rootPath, folderStamp, request]);

  const readNow = useCallback(async (): Promise<OrganizationOverview | null> => {
    if (!rootPath) return null;
    clearTimer();
    const overview = await request(rootPath);
    return openRootRef.current === rootPath ? overview : null;
  }, [clearTimer, request, rootPath]);

  const shown = read && read.rootPath === rootPath ? read : null;
  return { overview: shown?.overview ?? null, failed: shown !== null && shown.overview === null, readNow };
}

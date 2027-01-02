import { useCallback, useEffect, useRef, useState } from 'react';

import {
  nativeOrganizationMap,
  nativeOrganizationOverview,
  type AccountsDiffer,
  type OrganizationMap,
  type OrganizationMapHeldPosition,
  type OrganizationProblem,
  type OverviewDocument,
  type PastDue,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { afterRest, type CancelDelay } from '@/shared/lib/scheduling/delays';

/** A burst of folder changes (an agent writing several files) is read once, this long after its last change. */
const SETTLE_MS = 300;

/** Today in the person's own calendar, `YYYY-MM-DD`, as the commands take it. */
export function todayStamp(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * The positions this session has shown, per folder: memory only, never on disk, so a document
 * stays where it was seen while the app runs and the next layout lays out only what is new.
 */
const heldByFolder = new Map<string, Map<string, OrganizationMapHeldPosition>>();

export function heldPositionsOf(rootPath: string): OrganizationMapHeldPosition[] {
  return [...(heldByFolder.get(rootPath)?.values() ?? [])];
}

/** Keeps only finite positions: the layout refuses any other, and one bad answer must not stop every read after it. */
export function holdPositions(rootPath: string, positions: readonly OrganizationMapHeldPosition[]): void {
  const finite = positions.filter((position) => Number.isFinite(position.x) && Number.isFinite(position.y));
  heldByFolder.set(rootPath, new Map(finite.map((position) => [position.slug, position])));
}

export interface OrganizationMapRead {
  map: OrganizationMap;
  /** Each document's detail, for the panel. */
  details: ReadonlyMap<string, OverviewDocument>;
  /** What the folder's reading set aside, so the map can say which files it could not draw. */
  problems: readonly OrganizationProblem[];
  /** Each place where accounts differ, and each promise past its day. */
  accountsDiffer: readonly AccountsDiffer[];
  pastDue: readonly PastDue[];
}

const NOTHING: OrganizationMapRead = { map: { documents: [], links: [], extent: { minX: 0, minY: 0, maxX: 0, maxY: 0 }, sheet: null }, details: new Map(), problems: [], accountsDiffer: [], pastDue: [] };

async function readFolder(rootPath: string): Promise<OrganizationMapRead | null> {
  try {
    const today = todayStamp();
    const [map, overview] = await Promise.all([
      nativeOrganizationMap(rootPath, today, heldPositionsOf(rootPath)),
      nativeOrganizationOverview(rootPath, today),
    ]);
    if (!map) return NOTHING;
    return { map, details: new Map((overview?.documents ?? []).map((document) => [document.slug, document])), problems: overview?.problems ?? [], accountsDiffer: overview?.accountsDiffer ?? [], pastDue: overview?.pastDue ?? [] };
  } catch {
    return null;
  }
}

/**
 * The open organization folder's map and details: read when the folder opens and once per burst
 * of changes to `folderStamp`, `SETTLE_MS` after the last. A re-read keeps the last answer on
 * screen; a failed read is `failed`, never an empty folder. The newest read wins.
 */
export function useOrganizationMapRead(rootPath: string | null, folderStamp: unknown) {
  const [read, setRead] = useState<{ rootPath: string; value: OrganizationMapRead | null } | null>(null);
  const serialRef = useRef(0);
  const readRootRef = useRef<string | null>(null);
  const stampRef = useRef<unknown>(undefined);
  const timerRef = useRef<CancelDelay | null>(null);

  const readNow = useCallback((path: string) => {
    const serial = ++serialRef.current;
    return readFolder(path).then((value) => {
      if (serial !== serialRef.current) return;
      setRead((last) => (value === null && last?.rootPath === path && last.value ? last : { rootPath: path, value }));
    });
  }, []);

  useEffect(() => {
    const clear = () => {
      timerRef.current?.();
      timerRef.current = null;
    };
    if (!rootPath) {
      readRootRef.current = null;
      clear();
      return clear;
    }
    if (readRootRef.current !== rootPath) {
      readRootRef.current = rootPath;
      stampRef.current = folderStamp;
      clear();
      void readNow(rootPath);
      return undefined;
    }
    if (stampRef.current === folderStamp) return undefined;
    stampRef.current = folderStamp;
    clear();
    timerRef.current = afterRest(() => {
      timerRef.current = null;
      void readNow(rootPath);
    }, SETTLE_MS);
    return undefined;
  }, [rootPath, folderStamp, readNow]);

  useEffect(() => () => {
    timerRef.current?.();
  }, []);

  const shown = read && read.rootPath === rootPath ? read : null;
  /** Reads now, as after the page's own write; settles once this read's answer is on screen. */
  const reread = useCallback(async () => {
    // A write that ends after another folder opened must not replace that folder's read.
    if (rootPath && readRootRef.current === rootPath) await readNow(rootPath);
  }, [readNow, rootPath]);
  return { value: shown?.value ?? null, failed: shown !== null && shown.value === null, retry: reread, reread };
}

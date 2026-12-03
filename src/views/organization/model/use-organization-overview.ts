import { useCallback, useEffect, useRef, useState } from 'react';

import {
  nativeOrganizationOverview,
  type OrganizationOverview,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** Outside the installed app nothing is read: the folder answers as holding nothing. */
const NOTHING_READ: OrganizationOverview = {
  documents: [], accountsDiffer: [], paperOutOfDate: [], secondhand: [], notKnown: [], pastDue: [],
  sourcesUnread: [], problems: [], documentsRead: 0, documentsUnreadable: 0,
};

/** Today in the person's own calendar, `YYYY-MM-DD`, as the commands take it. */
export function todayStamp(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function readOverview(rootPath: string): Promise<OrganizationOverview | null> {
  return nativeOrganizationOverview(rootPath, todayStamp()).then((overview) => overview ?? NOTHING_READ, () => null);
}

/**
 * The open organization folder's overview, read again whenever `folderStamp` (the manifest) moves.
 * A re-read keeps the last answer on screen; a read that fails is `failed`, never an empty folder.
 * `readNow` answers `null`, and changes nothing, when another folder opened while it read.
 */
export function useOrganizationOverview(rootPath: string | null, folderStamp: unknown) {
  const [read, setRead] = useState<{ rootPath: string; overview: OrganizationOverview | null } | null>(null);
  const openRootRef = useRef(rootPath);
  useEffect(() => {
    openRootRef.current = rootPath;
  }, [rootPath]);

  const keep = useCallback((path: string, overview: OrganizationOverview | null) => {
    setRead((last) => (overview === null && last?.rootPath === path && last.overview ? last : { rootPath: path, overview }));
  }, []);

  const readNow = useCallback(async (): Promise<OrganizationOverview | null> => {
    if (!rootPath) return null;
    const overview = await readOverview(rootPath);
    if (openRootRef.current !== rootPath) return null;
    keep(rootPath, overview);
    return overview;
  }, [keep, rootPath]);

  useEffect(() => {
    if (!rootPath) return;
    let current = true;
    void readOverview(rootPath).then((overview) => {
      if (current) keep(rootPath, overview);
    });
    return () => {
      current = false;
    };
  }, [keep, rootPath, folderStamp]);

  const shown = read && read.rootPath === rootPath ? read : null;
  return { overview: shown?.overview ?? null, failed: shown !== null && shown.overview === null, readNow };
}

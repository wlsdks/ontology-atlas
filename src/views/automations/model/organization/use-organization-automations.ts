import { useCallback, useEffect, useRef, useState } from 'react';

import type { AutomationListing, ListedAutomation } from '@/shared/lib/automations/automation-listing';
import { listAutomations, readyMadeAutomations } from '@/shared/lib/automations/tauri-automations';

/** A burst of folder changes (an agent writing several files) is read once, this long after its last change. */
const SETTLE_MS = 300;

interface ReadState {
  rootPath: string;
  listing: AutomationListing | null;
  readyMade: ListedAutomation[];
  failed: boolean;
}

export interface OrganizationAutomationsRead {
  /** The folder's own automations, as last read; `null` before the first read ends. */
  listing: AutomationListing | null;
  /** The ready-made automations an organization folder starts from, the one that fits first; read only while the folder holds none. */
  readyMade: ListedAutomation[];
  reading: boolean;
  /** The read failed with nothing read before it. */
  failed: boolean;
  /** Reads now, as after the app's own write. */
  reread: () => void;
}

/**
 * The automations of the organization folder at `rootPath`: read when the folder opens, and once
 * per burst of changes to `folderStamp`, `SETTLE_MS` after the last. The newest read wins; a failed
 * re-read keeps what was read. The ready-made ones are worded for `locale`. Outside the installed
 * app nothing is read.
 */
export function useOrganizationAutomations(rootPath: string | null, folderStamp: unknown, locale: string): OrganizationAutomationsRead {
  const [read, setRead] = useState<ReadState | null>(null);
  const serialRef = useRef(0);
  const readRootRef = useRef<string | null>(null);
  const readLocaleRef = useRef(locale);
  const stampRef = useRef<unknown>(undefined);
  const timerRef = useRef<number | null>(null);

  const readNow = useCallback((path: string) => {
    const serial = ++serialRef.current;
    const readFolder = async () => {
      const listing = await listAutomations(path, 'organization');
      // Only a folder that holds no automation draws the ready-made ones.
      const readyMade = listing?.automations.length === 0 ? await readyMadeAutomations('organization', locale) : null;
      return { listing, readyMade: readyMade ?? [] };
    };
    void readFolder().then(
      ({ listing, readyMade }) => {
        if (serial !== serialRef.current) return;
        setRead({ rootPath: path, listing, readyMade, failed: listing === null });
      },
      () => {
        if (serial !== serialRef.current) return;
        setRead((last) => (last?.rootPath === path ? last : { rootPath: path, listing: null, readyMade: [], failed: true }));
      },
    );
  }, [locale]);

  useEffect(() => {
    const clear = () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = null;
    };
    if (!rootPath) {
      readRootRef.current = null;
      clear();
      return clear;
    }
    if (readRootRef.current !== rootPath || readLocaleRef.current !== locale) {
      readRootRef.current = rootPath;
      readLocaleRef.current = locale;
      stampRef.current = folderStamp;
      clear();
      readNow(rootPath);
      return undefined;
    }
    if (stampRef.current === folderStamp) return undefined;
    stampRef.current = folderStamp;
    clear();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      readNow(rootPath);
    }, SETTLE_MS);
    return undefined;
  }, [rootPath, folderStamp, locale, readNow]);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  const reread = useCallback(() => {
    if (rootPath) readNow(rootPath);
  }, [readNow, rootPath]);
  const shown = read && read.rootPath === rootPath ? read : null;
  return {
    listing: shown?.listing ?? null,
    readyMade: shown?.readyMade ?? [],
    reading: rootPath !== null && shown === null,
    failed: shown?.failed ?? false,
    reread,
  };
}

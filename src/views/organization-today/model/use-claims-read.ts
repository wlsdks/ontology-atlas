import { useEffect, useMemo, useState } from 'react';

import { todayStamp } from '@/shared/lib/organization/today-stamp';
import {
  nativeOrganizationOverview,
  type OverviewDocument,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';

const NO_DOCUMENTS: ReadonlyMap<string, OverviewDocument> = new Map();

/**
 * The folder's documents with every claim and quote, which a risk's detail shows under its reasons:
 * the overview Organization reads, read only once a detail is open, and again when the folder
 * changes while one is. `null` until the first read lands; an empty map when it failed or outside
 * the app, so the detail still shows its reasons.
 */
export function useClaimsRead(rootPath: string | null, wanted: boolean, folderStamp: unknown): ReadonlyMap<string, OverviewDocument> | null {
  const [read, setRead] = useState<{ rootPath: string; stamp: unknown; documents: OverviewDocument[] } | null>(null);
  const fresh = read !== null && read.rootPath === rootPath && read.stamp === folderStamp;
  useEffect(() => {
    if (!wanted || !rootPath || fresh) return undefined;
    let live = true;
    nativeOrganizationOverview(rootPath, todayStamp()).then(
      (overview) => { if (live) setRead({ rootPath, stamp: folderStamp, documents: overview?.documents ?? [] }); },
      () => { if (live) setRead({ rootPath, stamp: folderStamp, documents: [] }); },
    );
    return () => { live = false; };
  }, [folderStamp, fresh, rootPath, wanted]);
  return useMemo(() => {
    if (!read || read.rootPath !== rootPath) return null;
    return read.documents.length === 0 ? NO_DOCUMENTS : new Map(read.documents.map((document) => [document.slug, document]));
  }, [read, rootPath]);
}

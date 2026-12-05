import { useEffect, useMemo, useState } from 'react';

import { nativeOrganizationCertainty, type OrganizationCertainty } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { certaintyIndex, type CertaintyIndex } from './answer-certainty';
import { todayStamp } from './use-organization-overview';

/**
 * How sure every standing answer of the folder at `rootPath` is, read once for each settled read of
 * the folder (`folderRead`, a new value each time the overview is read again). A read that fails
 * keeps the last; before the first answers, and outside the installed app, no answer has a mark.
 */
export function useAnswerCertainty(rootPath: string | null, folderRead: unknown): CertaintyIndex {
  const [read, setRead] = useState<{ rootPath: string; folderRead: unknown; certainty: OrganizationCertainty | null } | null>(null);
  const current = read !== null && read.rootPath === rootPath && read.folderRead === folderRead;
  useEffect(() => {
    if (rootPath === null || folderRead === null || current) return undefined;
    let live = true;
    void nativeOrganizationCertainty(rootPath, todayStamp()).then(
      (certainty) => {
        if (live) setRead({ rootPath, folderRead, certainty });
      },
      () => {
        if (live) setRead((last) => ({ rootPath, folderRead, certainty: last?.rootPath === rootPath ? last.certainty : null }));
      },
    );
    return () => {
      live = false;
    };
  }, [current, folderRead, rootPath]);
  const shown = read !== null && read.rootPath === rootPath ? read.certainty : null;
  return useMemo(() => certaintyIndex(shown), [shown]);
}

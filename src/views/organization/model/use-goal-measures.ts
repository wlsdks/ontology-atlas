import { useEffect, useState } from 'react';

import { nativeOrganizationMeasures, type OrganizationMeasures } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { measuresOfGoal } from './goal-measures';
import { todayStamp } from './use-organization-overview';

/**
 * The measures of the goal `slug` in the folder at `rootPath`, read while a goal is shown (`slug`
 * not `null`) and again each time `folderRead` is a new read of the folder. A read that fails keeps
 * the last one; outside the installed app nothing is read and the goal has none.
 */
export function useGoalMeasures(rootPath: string | null, slug: string | null, folderRead: unknown) {
  const [read, setRead] = useState<{ rootPath: string; folderRead: unknown; measures: OrganizationMeasures | null } | null>(null);
  const wanted = rootPath !== null && slug !== null;
  const current = read && read.rootPath === rootPath && read.folderRead === folderRead;
  useEffect(() => {
    if (!wanted || current) return undefined;
    let live = true;
    void nativeOrganizationMeasures(rootPath, todayStamp()).then(
      (measures) => {
        if (live) setRead({ rootPath, folderRead, measures });
      },
      () => {
        if (live) setRead((last) => ({ rootPath, folderRead, measures: last?.rootPath === rootPath ? last.measures : null }));
      },
    );
    return () => {
      live = false;
    };
  }, [current, folderRead, rootPath, wanted]);
  const shown = read && read.rootPath === rootPath ? read.measures : null;
  return slug === null ? measuresOfGoal(null, '') : measuresOfGoal(shown, slug);
}

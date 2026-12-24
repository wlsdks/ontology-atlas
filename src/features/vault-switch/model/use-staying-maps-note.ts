import { useCallback } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';

/** Whether `path` lies below `folder`, on either platform's separator. */
function isBelow(folder: string, path: string): boolean {
  const rest = path.startsWith(folder) ? path.slice(folder.length) : '';
  return rest.length > 1 && (/^[/\\]/.test(rest) || /[/\\]$/.test(folder));
}

/**
 * What taking a folder off the list does to the listed maps inside it: they stay, but the folder's
 * permission was what let Atlas read their code unless Git or a pick of its own does. Null without one.
 */
export function useStayingMapsNote(records: readonly LocalFsHandleRecord[]): (record: LocalFsHandleRecord) => string | null {
  const t = useTranslations('settingsFolder');
  const format = useFormatter();
  return useCallback(
    (record) => {
      const folder = record.desktopRootPath;
      const inside = folder ? records.filter((other) => other.desktopRootPath && isBelow(folder, other.desktopRootPath)) : [];
      if (inside.length === 0) return null;
      return t('recentForgetMapsStay', { count: inside.length, names: format.list(inside.map((other) => other.name), { type: 'conjunction' }) });
    },
    [records, t, format],
  );
}

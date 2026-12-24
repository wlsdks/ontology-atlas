import { useCallback } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { PROJECT_VAULT_DIR } from '@/shared/lib/vault-folder/project-vault-dir';

/** Whether `path` lies below `folder`, on either platform's separator. */
function isBelow(folder: string, path: string): boolean {
  const rest = path.startsWith(folder) ? path.slice(folder.length) : '';
  return rest.length > 1 && (/^[/\\]/.test(rest) || /[/\\]$/.test(folder));
}

/** The project whose map `path` is by its place, or null. */
function projectAround(path: string): string | null {
  const end = path.length - PROJECT_VAULT_DIR.length;
  return path.endsWith(PROJECT_VAULT_DIR) && end > 1 && /[/\\]/.test(path[end - 1]) ? path.slice(0, end - 1) : null;
}

/** A folder with the one that holds it: a map and its project share a name, so the name alone reads as the folder that goes. */
function placeOf(path: string): string {
  return path.split(/[/\\]/).filter(Boolean).slice(-2).join(path.includes('\\') ? '\\' : '/');
}

/**
 * What taking a folder off the list does to the listed maps that stay: those inside it, and the map of
 * a project around it that is not listed itself. The permission that goes was what let Atlas read their
 * code, unless Git or a pick of its own does. Null without one. `records` is every listed folder, the open
 * one included, whatever the list on screen leaves out.
 */
export function useStayingMapsNote(records: readonly LocalFsHandleRecord[]): (record: LocalFsHandleRecord) => string | null {
  const t = useTranslations('settingsFolder');
  const format = useFormatter();
  return useCallback(
    (record) => {
      const folder = record.desktopRootPath;
      if (!folder) return null;
      const listed = new Set(records.map((other) => other.desktopRootPath));
      const staying = records.flatMap(({ desktopRootPath: path }) => {
        if (!path || path === folder) return [];
        const project = projectAround(path);
        const loses = isBelow(folder, path) || (project !== null && !listed.has(project) && isBelow(project, folder));
        return loses ? placeOf(path) : [];
      });
      if (staying.length === 0) return null;
      return t('recentForgetMapsStay', { count: staying.length, names: format.list(staying, { type: 'conjunction' }) });
    },
    [records, t, format],
  );
}

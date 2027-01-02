import { useCallback } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import type { LocalVaultActions } from '@/entities/vault-session';
import type { Taken } from '@/shared/contract/vault';
import { folderHolds } from '@/shared/lib/agent-chat/folder-holds';

export type TellRemovals = LocalVaultActions['tellRemovals'];

/** A folder with the one that holds it: a map and its project share a name, so the name alone reads as the folder that goes. */
function placeOf(path: string): string {
  const parts = path.split(/[/\\]/).filter(Boolean);
  const isInDocs = parts.at(-2) === 'docs' && parts.at(-1) === 'ontology';
  return parts.slice(isInDocs ? -3 : -2).join(path.includes('\\') ? '\\' : '/');
}

/** What a press takes with it, in words: null when nothing more goes. Without an answer it says that. */
export function useRemovalSentence(): (taken: Taken | 'untold') => string | null {
  const t = useTranslations('settingsFolder');
  const format = useFormatter();
  return useCallback(
    (taken) => {
      if (taken === 'untold') return t('recentForgetUnchecked');
      const names = (paths: readonly string[]) => format.list(paths.map(placeOf), { type: 'conjunction' });
      const { maps, pausedMaps, codeFolders, unchecked } = taken;
      const said = [
        maps.length > 0 ? t('recentForgetMapsStay', { count: maps.length, names: names(maps) }) : null,
        pausedMaps.length > 0 ? t('recentForgetMapsPause', { count: pausedMaps.length, names: names(pausedMaps) }) : null,
        codeFolders.length > 0 ? t('recentForgetCodeToo', { names: names(codeFolders) }) : null,
        unchecked ? t('recentForgetUnchecked') : null,
      ].filter(Boolean);
      return said.length > 0 ? said.join(' ') : null;
    },
    [t, format],
  );
}

/** Asks the app what taking one folder off the list takes with it, for the question to say. */
export function useRemovalNote(tellRemovals: TellRemovals): (record: LocalFsHandleRecord) => Promise<string | null> {
  const t = useTranslations('settingsFolder');
  const sentenceOf = useRemovalSentence();
  return useCallback(
    async (record) => {
      const told = await tellRemovals([[record]]).catch(() => 'untold' as const);
      const taken = told === 'untold' ? told : (told.removals[0] ?? 'untold');
      const leaving = [record, ...(record.choice?.records ?? [])].map(({ desktopRootPath }) => desktopRootPath);
      const losing = new Set([...leaving, ...(taken === 'untold' ? [] : [...taken.maps, ...taken.pausedMaps])]);
      const stopsWork = folderHolds.read().some(({ folder }) => losing.has(folder));
      return [stopsWork ? t('recentForgetStopsWork') : null, sentenceOf(taken)].filter(Boolean).join(' ') || null;
    },
    [tellRemovals, sentenceOf, t],
  );
}

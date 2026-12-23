import { useCallback } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { handNoteDay } from '@/shared/lib/agent-request/organization-request';

import { todayStamp } from './today-stamp';

/** How a source is called: `file` says the name is the file's own, drawn as file names are. */
export interface SourceName {
  name: string;
  file: boolean;
}

/**
 * What a screen calls the source at `path`: a file by its name, and a note typed by hand by its day
 * and number that day, since nobody gave `2026-12-23-4.md` its name. The year is said once it is
 * another year.
 */
export function useSourceName(): (path: string) => SourceName {
  const t = useTranslations('organization');
  const format = useFormatter();
  return useCallback((path) => {
    const note = handNoteDay(path);
    const written = note ? new Date(`${note.day}T00:00:00`) : null;
    if (!note || !written || Number.isNaN(written.getTime())) return { name: path.split('/').pop() ?? path, file: true };
    const year = todayStamp().startsWith(note.day.slice(0, 4)) ? undefined : 'numeric';
    return { name: t('noteOf', { date: format.dateTime(written, { year, month: 'long', day: 'numeric' }), n: note.n }), file: false };
  }, [format, t]);
}

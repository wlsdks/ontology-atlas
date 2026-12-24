import { useCallback } from 'react';
import { useLocale } from 'use-intl';

import { LOCALE_META, type LocaleMeta } from '@/i18n/locales';

/** A day in the reader's own short form: `2026. 11. 13.`, `Nov 13, 2026`. */
export function useDayFormat() {
  const locale = useLocale();
  const tag = (LOCALE_META as Record<string, LocaleMeta>)[locale]?.intlTag ?? 'en-US';
  return useCallback((day: Date, timeZone?: string) => day.toLocaleDateString(tag, { dateStyle: 'medium', timeZone }), [tag]);
}

/** The day a frontmatter value states; a written day (`2026-12-19`) is that day in every time zone. */
export function writtenDay(value: unknown): { day: Date; timeZone: string | undefined } | null {
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) return null;
  return { day: new Date(value), timeZone: /^\d{4}-\d{2}-\d{2}$/.test(value) ? 'UTC' : undefined };
}

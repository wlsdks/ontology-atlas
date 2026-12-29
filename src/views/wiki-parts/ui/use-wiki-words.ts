import { useFormatter, useTranslations } from 'use-intl';

import type { WikiFile } from '@/shared/contract/wiki';
import { calendarDaysBetween } from '@/shared/lib/locale-text/calendar-days';

/** Names that say nothing without their folder. */
const NAMED_BY_FOLDER = /^(?:mod\.rs|lib\.rs|main\.rs|index\.[jt]sx?|main\.[jt]sx?|__init__\.py)$/;

export function shortPath(path: string): string {
  const names = path.split('/');
  return names.slice(NAMED_BY_FOLDER.test(names.at(-1)!) ? -2 : -1).join('/');
}

/** What the days and the files of a change are called. */
export function useWikiWords(nowMs: number) {
  const t = useTranslations('wikiParts');
  const format = useFormatter();
  const thisYear = new Date(nowMs).getFullYear();
  const date = (at: Date) => format.dateTime(at, { month: 'short', day: 'numeric', ...(at.getFullYear() === thisYear ? null : { year: 'numeric' }) });
  const dayHead = ({ at, ago }: { at: Date; ago: number }) => (ago === 0 ? t('first.today') : ago === 1 ? t('first.yesterday') : date(at));
  return {
    day: (moment: string | null) => (moment === null ? t('part.undated') : dayHead({ at: new Date(moment), ago: calendarDaysBetween(Date.parse(moment), nowMs) })),
    dayHead,
    mostIn: ([file]: readonly WikiFile[]) => (file ? shortPath(file.path) : null),
  };
}

export type WikiWords = ReturnType<typeof useWikiWords>;

/** A Korean page keeps its words whole, and WebKit then breaks English at any mark: "three." from "js". */
export const wrapOf = (text: string) => (/[\u3131-\uD79D]/.test(text) ? '[overflow-wrap:anywhere]' : '[word-break:normal] [overflow-wrap:anywhere]');

import { useLocale, useNow, useTranslations } from 'use-intl';
import type { RecheckRow } from '../../model/recheck';
import type { TriageChange, TriageGroup } from '../../model/recheck-triage';
import type { RecheckReading } from '../../model/use-recheck';

/** Commit types the digest names a kind of work for; any other reads as Other. */
const NAMED_KINDS = new Set(['feat', 'fix', 'docs', 'chore', 'refactor', 'perf', 'test', 'style', 'design', 'build', 'ci', 'revert']);
const DAY_MS = 86_400_000;
/** Within a week a change reads as a day count ("3 days ago"); older, as its date. */
const RELATIVE_DAYS = 7;

export const fileName = (path: string) => path.replace(/\/$/, '').split('/').at(-1) ?? path;

/** "yesterday", "3 days ago", then "Dec 3": when a row's code changed, in the reader's words. */
export function useWhen(): (iso: string | null | undefined) => string {
  const locale = useLocale();
  const now = useNow();
  return (iso) => {
    if (!iso) return '';
    const at = new Date(iso);
    const days = Math.floor((startOfDay(now) - startOfDay(at)) / DAY_MS);
    if (days >= 0 && days < RELATIVE_DAYS) return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-days, 'day');
    return shortDate(locale, at);
  };
}

function startOfDay(at: Date): number {
  return new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();
}

export function shortDate(locale: string, at: Date): string {
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(at);
}

/** The day a review names (`2026-12-19`), which is that day in every time zone. */
export function checkedDay(locale: string, day: string): string {
  return shortDate(locale, new Date(`${day.slice(0, 10)}T00:00`));
}

/** The tab's name with how many rows it lists, or the name alone until they are known: never a 0 nobody counted. */
export function useRecheckTabLabel({ unread }: Pick<RecheckReading, 'unread'>, total: number): string {
  const t = useTranslations('changeBriefing.tabs');
  return unread ? t('recheckUncounted') : t('recheck', { count: total });
}

export function useKindLabel(): (type: string | null | undefined) => string {
  const kind = useTranslations('changeDigest.kind');
  return (type) => kind(type && NAMED_KINDS.has(type) ? (type as 'feat') : 'other', { count: 1 });
}

/** A group's title: its change, or the reason a person or a reader gave. */
export function useGroupTitle(): (group: TriageGroup) => string {
  const t = useTranslations('changeBriefing.recheck');
  return (group) => {
    switch (group.kind) {
      case 'change':
        return group.title ?? '';
      case 'gone':
        return t('fileGone');
      case 'other':
        return t('otherChanges');
      case 'reason':
        return t(REASON_TITLES[group.reason as keyof typeof REASON_TITLES] ?? 'unverifiableHeader');
    }
  };
}

const REASON_TITLES = { raised: 'raisedHeader', 'changed-since-review': 'changedHeader', unverifiable: 'unverifiableHeader' } as const;

/** A change's title, kind and day in one line, or '' while Git has not named it. */
export function useChangeLine(): (change: Partial<TriageChange> | undefined) => string {
  const t = useTranslations('changeBriefing.recheck');
  const locale = useLocale();
  const kind = useKindLabel();
  return (change) => change?.title && change.committedAt
    ? `${change.title} · ${t('causeMeta', { kind: kind(change.type), date: shortDate(locale, new Date(change.committedAt)) })}`
    : '';
}

/** A row's one plain line: where it sits on the map, when its code changed and which file, or the note a person left. */
export function useRowLine(areaOf: (row: RecheckRow) => string | null): (row: RecheckRow) => string {
  const t = useTranslations('changeBriefing.recheck');
  const locale = useLocale();
  const when = useWhen();
  return (row) => {
    switch (row.reason) {
      case 'raised':
        return row.note ?? '';
      case 'changed-since-review':
        return row.reviewedBy ? t('changedBy', { name: row.reviewedBy }) : t('changedPlain');
      case 'unverifiable':
        return t('unverifiablePlain');
      default: {
        if (!row.path) return '';
        const area = areaOf(row);
        const { path, changedAt } = row.behind ?? row;
        const file = fileName(path ?? row.path);
        if (row.checkedOn !== undefined) return [t('checkedOn', { date: checkedDay(locale, row.checkedOn) }), area, file].filter(Boolean).join(' · ');
        if (row.pathGone) return [area, file, t('fileGone')].filter(Boolean).join(' · ');
        return area ? t('rowLine', { area, when: when(changedAt), file }) : t('rowLinePlain', { when: when(changedAt), file });
      }
    }
  };
}

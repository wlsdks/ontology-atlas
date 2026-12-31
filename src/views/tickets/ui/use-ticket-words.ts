import { useCallback, useMemo } from 'react';
import { useFormatter, useLocale, useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import type { PlaceOf, TicketPlace } from '@/shared/contract/tickets';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';

import type { TicketGroup } from '../model/ticket-groups';

const MINUTE_MS = 60_000;
const UNITS = [
  { unit: 'day', ms: 86_400_000 },
  { unit: 'hour', ms: 3_600_000 },
  { unit: 'minute', ms: MINUTE_MS },
] as const;

const slugOfNote = (note: string) => note.replace(/\.md$/, '');

/** What a ticket's moments, places and groups are called on the page. */
export function useTicketWords(nowMs: number) {
  const t = useTranslations('tickets');
  const format = useFormatter();
  const dayOf = (ms: number) => format.dateTime(ms, { year: 'numeric', month: 'numeric', day: 'numeric' });
  /** A time today, "yesterday" and a time, or a date and a time: these stand in sentences, where a weekday of one letter is not read as one. */
  const clock = (moment: string) => {
    const atMs = Date.parse(moment);
    const time = format.dateTime(atMs, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    if (dayOf(atMs) === dayOf(nowMs)) return time;
    const yesterday = new Date(nowMs);
    yesterday.setDate(yesterday.getDate() - 1);
    return dayOf(atMs) === dayOf(yesterday.getTime()) ? t('yesterday', { time }) : t('onDay', { day: format.dateTime(atMs, { month: 'short', day: 'numeric' }), time });
  };
  const locale = useLocale();
  const { manifest } = useLocalVaultState('manifest');
  const titles = useMemo(() => new Map(manifest?.docs.map(({ slug, title, frontmatter }) => [slug, resolveLocaleDisplayName(frontmatter, locale, title)])), [manifest, locale]);
  /** A ticket names a concept by its slug, and one the map does not have is called by the end of it. */
  const place = useCallback((place: PlaceOf | TicketPlace): string => {
    const conceptAt = (slug: string, title = slug.slice(slug.lastIndexOf('/') + 1)) => titles.get(slug) ?? title;
    if (place.kind === 'path') return place.path;
    if (place.kind === 'concept') return 'note' in place ? conceptAt(slugOfNote(place.note), place.concept) : conceptAt(place.concept);
    // Another concept has that slug now, so its title is not said.
    if (place.kind === 'lost-concept') return place.concept.slice(place.concept.lastIndexOf('/') + 1);
    if (place.kind === 'module-of') return `${conceptAt(slugOfNote(place.note), place.concept)} · ${place.folder}`;
    return place.folder === '' ? t('topFolder') : place.folder;
  }, [titles, t]);
  /** At least a minute: a ticket does not count seconds. */
  const span = (moment: string) => {
    const ms = Math.max(MINUTE_MS, nowMs - Date.parse(moment));
    const { unit, ms: unitMs } = UNITS.find((each) => ms >= each.ms)!;
    return format.number(Math.floor(ms / unitMs), { style: 'unit', unit, unitDisplay: 'short' });
  };
  const isOnMap = (place: TicketPlace) => place.kind === 'path' || (place.kind === 'concept' && (titles.size === 0 || titles.has(place.concept)));
  return {
    /** Said only of a concept, and only while the map is there to look in. */
    isOnMap,
    /** The slug the map finds a place's concept by; of a place that is none, or that the map does not have, nothing. */
    conceptOf: (place: PlaceOf | TicketPlace): string | undefined => {
      if (place.kind === 'path' || place.kind === 'folder' || place.kind === 'lost-concept') return undefined;
      if ('note' in place) return slugOfNote(place.note);
      return isOnMap(place) ? place.concept : undefined;
    },
    place,
    span,
    goingOnFor: (moment: string) => t('for', { time: span(moment) }),
    ago: (moment: string) => (nowMs - Date.parse(moment) < MINUTE_MS ? t('justNow') : t('ago', { time: span(moment) })),
    clock,
    group: (group: TicketGroup) => {
      if (group.kind !== 'merged-on') return t(`group.${group.kind}`);
      if (group.day === null) return t('group.merged-undated');
      const [year = 0, month = 1, day = 1] = group.day.split('-').map(Number);
      return t('group.merged-on', { day: format.dateTime(new Date(year, month - 1, day), { month: 'long', day: 'numeric' }) });
    },
  };
}

export type TicketWords = ReturnType<typeof useTicketWords>;

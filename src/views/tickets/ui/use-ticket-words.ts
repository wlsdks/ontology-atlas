import { useMemo } from 'react';
import { useFormatter, useLocale, useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import type { PlaceOf, TicketPlace } from '@/shared/contract/tickets';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import { useClockTime } from '@/shared/lib/locale-text/use-clock-time';

import type { TicketGroup } from '../model/ticket-groups';

const MINUTE_MS = 60_000;
const UNITS = [
  { unit: 'day', ms: 86_400_000 },
  { unit: 'hour', ms: 3_600_000 },
  { unit: 'minute', ms: MINUTE_MS },
] as const;

/** What a ticket's moments, places and groups are called on the page. */
export function useTicketWords(nowMs: number) {
  const t = useTranslations('tickets');
  const format = useFormatter();
  const clock = useClockTime(nowMs);
  const locale = useLocale();
  const { manifest } = useLocalVaultState('manifest');
  const titles = useMemo(() => new Map(manifest?.docs.map(({ slug, title, frontmatter }) => [slug, resolveLocaleDisplayName(frontmatter, locale, title)])), [manifest, locale]);
  /** A ticket names a concept by its slug, and one that left the map keeps it. */
  const conceptAt = (slug: string, title = slug) => titles.get(slug) ?? title;
  /** At least a minute: a ticket does not count seconds. */
  const span = (moment: string) => {
    const ms = Math.max(MINUTE_MS, nowMs - Date.parse(moment));
    const { unit, ms: unitMs } = UNITS.find((each) => ms >= each.ms)!;
    return format.number(Math.floor(ms / unitMs), { style: 'unit', unit, unitDisplay: 'short' });
  };
  return {
    /** Said only of a concept, and only while the map is there to look in. */
    isOnMap: (place: TicketPlace) => place.kind !== 'concept' || titles.size === 0 || titles.has(place.concept),
    place: (place: PlaceOf | TicketPlace): string => {
      if (place.kind === 'path') return place.path;
      if (place.kind === 'concept') return 'note' in place ? conceptAt(place.note.replace(/\.md$/, ''), place.concept) : conceptAt(place.concept);
      if (place.kind === 'module-of') return `${place.concept} · ${place.folder}`;
      return place.folder === '' ? t('topFolder') : place.folder;
    },
    span,
    goingOnFor: (moment: string) => t('for', { time: span(moment) }),
    ago: (moment: string) => (nowMs - Date.parse(moment) < MINUTE_MS ? t('justNow') : t('ago', { time: span(moment) })),
    clock: (moment: string) => clock(Date.parse(moment)),
    group: (group: TicketGroup) => {
      if (group.kind !== 'merged-on') return t(`group.${group.kind}`);
      if (group.day === null) return t('group.merged-undated');
      const [year = 0, month = 1, day = 1] = group.day.split('-').map(Number);
      return t('group.merged-on', { day: format.dateTime(new Date(year, month - 1, day), { month: 'long', day: 'numeric' }) });
    },
  };
}

export type TicketWords = ReturnType<typeof useTicketWords>;

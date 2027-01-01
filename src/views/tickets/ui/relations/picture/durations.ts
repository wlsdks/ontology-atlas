import { useCallback } from 'react';
import { useFormatter, useLocale } from 'use-intl';

import type { TicketInTime } from '@/shared/contract/tickets';

const MINUTE_MS = 60_000;
const MINUTES_OF_AN_HOUR = 60;
const HOURS_OF_A_DAY = 24;

/** From its beginning to its end; `null` while it goes on. */
export const ranFor = (ticket: Pick<TicketInTime, 'beganAt' | 'endedAt'> | undefined): number | null =>
  ticket?.beganAt && ticket.endedAt ? Math.max(0, Date.parse(ticket.endedAt) - Date.parse(ticket.beganAt)) : null;

/** Rounded to the one unit that says most: minutes, hours or days. */
export function shortDuration(ms: number, locale: string): string {
  const minutes = Math.max(1, Math.round(ms / MINUTE_MS));
  const hours = Math.round(ms / MINUTE_MS / MINUTES_OF_AN_HOUR);
  const [value, unit] = minutes < MINUTES_OF_AN_HOUR ? [minutes, 'minute'] : hours < HOURS_OF_A_DAY ? [hours, 'hour'] : [Math.round(ms / MINUTE_MS / MINUTES_OF_AN_HOUR / HOURS_OF_A_DAY), 'day'];
  // The narrow Japanese units are Latin letters.
  return new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: locale === 'ja' ? 'short' : 'narrow' }).format(value).replaceAll(' ', '');
}

/** The same to the minute. */
export function useLongDuration(): (ms: number) => string {
  const format = useFormatter();
  const locale = useLocale();
  return useCallback((ms) => {
    const minutes = Math.max(1, Math.round(ms / MINUTE_MS));
    const [hours, rest] = [Math.floor(minutes / MINUTES_OF_AN_HOUR), minutes % MINUTES_OF_AN_HOUR];
    const unit = (value: number, of: 'hour' | 'minute') => format.number(value, { style: 'unit', unit: of, unitDisplay: locale === 'en' ? 'narrow' : 'short' });
    return [hours > 0 ? unit(hours, 'hour') : null, rest > 0 || hours === 0 ? unit(rest, 'minute') : null].filter(Boolean).join(' ');
  }, [format, locale]);
}

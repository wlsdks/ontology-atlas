import { useCallback } from 'react';
import { useFormatter, useLocale } from 'use-intl';

import { todayStamp } from './today-stamp';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A day written `YYYY-MM-DD` as a person says it, with its year once it is another year. Any other
 * text comes back as it was given, so an answer that may be a day can be passed whole.
 */
export function useDayWords(): (text: string) => string {
  const format = useFormatter();
  const locale = useLocale();
  return useCallback((text) => {
    const day = DAY.test(text) ? new Date(`${text}T00:00:00`) : null;
    if (!day || Number.isNaN(day.getTime())) return text;
    return format.dateTime(day, text.slice(0, 4) === todayStamp().slice(0, 4)
      ? { month: 'short', day: 'numeric' }
      : { year: 'numeric', month: locale === 'en' ? 'short' : 'numeric', day: 'numeric' });
  }, [format, locale]);
}

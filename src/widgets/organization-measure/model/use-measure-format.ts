import { useMemo } from 'react';
import { useFormatter } from 'use-intl';

import { MEASURE_SIGNIFICANT_DIGITS, type MeasureFormat } from './measure-words';

/** How every screen that names a measure writes its numbers and days in the person's language. */
export function useMeasureFormat(): MeasureFormat {
  const intl = useFormatter();
  return useMemo(() => ({
    number: (value) => intl.number(value, { maximumSignificantDigits: MEASURE_SIGNIFICANT_DIGITS }),
    date: (stamp) => intl.dateTime(new Date(`${stamp}T00:00:00Z`), { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }),
  }), [intl]);
}

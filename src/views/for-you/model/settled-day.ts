import type { useFormatter } from 'use-intl';

/** The day a dated answer mark names (`…, 2026-12-28)`), which is that day in every time zone. */
export function settledDay(format: ReturnType<typeof useFormatter>, stamp: string): string {
  const [year = 0, month = 1, day = 1] = (/(\d{4})-(\d{2})-(\d{2})/.exec(stamp) ?? []).slice(1).map(Number);
  return format.dateTime(new Date(Date.UTC(year, month - 1, day)), { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

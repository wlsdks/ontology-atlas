import { redirect } from '@tanstack/react-router';

import type { AppLocale } from '@/i18n/locales';
import type { AppAddress } from '@/shared/lib/navigation/app-address';
import { computerSearch, RETIRED_WORK_CHART_VIEW } from '@/shared/lib/navigation/screen-searches';

/**
 * The chart of CPU and memory was a view of Work; it is one of This computer now. A shipped
 * `/work-status?view=timeline` link opens it there with the session, unit, span and moment it held. Any other Work
 * address stays (`null`).
 */
export function retiredWorkChartTarget(search: Record<string, unknown>): AppAddress | null {
  if (search.view !== RETIRED_WORK_CHART_VIEW) return null;
  const { session, unit, span, at } = computerSearch(search);
  // Without a unit the old address meant CPU, whatever was looked at last.
  return { to: '/$locale/this-computer/', search: { view: 'chart', session, unit: unit ?? 'cpu', span, at } };
}

export function redirectRetiredWorkChart(locale: AppLocale, search: Record<string, unknown>): void {
  const target = retiredWorkChartTarget(search);
  if (target) throw redirect({ ...target, params: { locale }, replace: true });
}

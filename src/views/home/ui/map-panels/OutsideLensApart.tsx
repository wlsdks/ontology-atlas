import { lazy, type ComponentProps } from 'react';
import { useLocale } from 'use-intl';

import type { AppLocale } from '@/i18n/locales';
import { loadLaterMessages } from '@/i18n/workbench-catalog';
import { OUTSIDE_LENS_NAMESPACES } from '@/i18n/workbench-namespaces';
import { SilentSuspense } from '@/shared/ui/fallbacks/silent-suspense';

const seatIn = (locale: AppLocale) => lazy(async () => {
  const [{ OutsideLensSeat }] = await Promise.all([import('./OutsideLensSeat'), loadLaterMessages(locale, OUTSIDE_LENS_NAMESPACES)]);
  return { default: OutsideLensSeat };
});
const SEATS: Record<AppLocale, ReturnType<typeof seatIn>> = { en: seatIn('en'), ko: seatIn('ko'), ja: seatIn('ja'), zh: seatIn('zh') };

/** The list with its code and words, which come as the lens opens and are no part of the map. */
export function OutsideLensApart(props: ComponentProps<(typeof SEATS)[AppLocale]>) {
  const Seat = SEATS[useLocale() as AppLocale];
  return <SilentSuspense><Seat {...props} /></SilentSuspense>;
}

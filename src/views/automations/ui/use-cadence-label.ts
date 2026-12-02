import { useTranslations } from 'use-intl';

import { cadenceKey, cadenceMinutes, type RoundCadence } from '@/entities/library-round';

/** A cadence as the schedule row and the builder say it: "Every hour", "Every 10 minutes", "Daily at 09:00". */
export function useCadenceLabel(): (cadence: RoundCadence) => string {
  const t = useTranslations('automations');
  const cadenceText = useTranslations('library.rounds.cadence');
  return (cadence) => {
    const key = cadenceKey(cadence);
    const minutes = cadenceMinutes(cadence);
    if (key === 'minutes') return cadenceText('everyMinutes', { count: minutes! });
    if (key === 'hours') return cadenceText('everyHours', { count: minutes! / 60 });
    if (key === 'hour' || key === '6h') return t(`cadence.${key}`);
    const time = 'daily' in cadence ? cadence.daily : '09:00';
    return t(key === 'daily' ? 'cadence.dailyAt' : 'cadence.weekdaysAt', { time });
  };
}

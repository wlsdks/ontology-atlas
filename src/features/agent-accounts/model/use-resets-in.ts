import { useTranslations } from 'use-intl';

const MINUTES_OF_DAY = 1440;

/** The time left, rounded up to the minute, in the two largest units; a last minute is one until it is over. */
export function timeLeftOf(ms: number): { is: 'days'; days: number; hours: number } | { is: 'hours'; hours: number; minutes: number } | { is: 'minutes'; minutes: number } {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes >= MINUTES_OF_DAY) return { is: 'days', days: Math.floor(minutes / MINUTES_OF_DAY), hours: Math.floor((minutes % MINUTES_OF_DAY) / 60) };
  return minutes >= 60 ? { is: 'hours', hours: Math.floor(minutes / 60), minutes: minutes % 60 } : { is: 'minutes', minutes };
}

/** How long until a limit starts anew, in words. */
export function useResetsIn(nowMs: number): (resetsAt: number) => string {
  const t = useTranslations('navRail.usage.resetsIn');
  return (resetsAt) => {
    const { is, ...left } = timeLeftOf(resetsAt - nowMs);
    return t(is, left);
  };
}

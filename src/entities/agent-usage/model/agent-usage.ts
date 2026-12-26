/** The account windows an agent reports; Claude's `five_hour` and `seven_day`, in drawing order. */
export const LIMIT_WINDOWS = ['fiveHour', 'weekly'] as const;
export type LimitWindow = (typeof LIMIT_WINDOWS)[number];

/** A limit at this share or more is named beside the conversation and before a mapping run. */
export const LIMIT_NOTICE_PERCENT = 70;
/** A limit at this share or more turns the warning tone. */
export const LIMIT_WARNING_PERCENT = 85;

export type LimitLevel = 'calm' | 'notice' | 'warning';

export function limitPercent(usedFraction: number): number {
  return Math.round(usedFraction * 100);
}

export function limitLevel(percent: number): LimitLevel {
  if (percent >= LIMIT_WARNING_PERCENT) return 'warning';
  if (percent >= LIMIT_NOTICE_PERCENT) return 'notice';
  return 'calm';
}

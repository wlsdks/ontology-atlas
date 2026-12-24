import type { Vital } from '../bar/computer-vitals';

export type ShareSaid = { kind: 'share'; percent: number; over: boolean; staleSinceMs: number | null } | { kind: Exclude<Vital['kind'], 'figure'> };

/** A vital as one share of the whole, for a line with no room for two figures. */
export function shareOf(vital: Vital): ShareSaid {
  if (vital.kind !== 'figure') return { kind: vital.kind };
  const share = vital.total === 0 ? 0 : (Number(vital.used) / vital.total) * 100;
  return { kind: 'share', percent: Math.min(100, Math.round(share)), over: vital.over, staleSinceMs: vital.staleSinceMs };
}

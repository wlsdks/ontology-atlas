import { limitPercent, LIMIT_WINDOWS } from '@/entities/agent-usage';
import type { UsageFigures } from '@/shared/lib/agent-accounts/agent-accounts-link';

import { LENGTH_MS } from './time-passed';

/** When a limit that was met starts anew. `passed` with no time: a new window runs, so it did, and nobody said when. */
export type LimitReset = { is: 'ahead'; atMs: number } | { is: 'passed'; atMs: number | null } | { is: 'unknown' };

/** The reset of the limit a turn met at `hitAtMs`, by what its account told last. Where two are full, the later one counts. */
export function limitResetOf(told: UsageFigures | null, hitAtMs: number, nowMs: number): LimitReset {
  const windows = LIMIT_WINDOWS.flatMap((window) => {
    const limit = told?.[window];
    return limit ? [{ ...limit, beganAt: limit.resetsAt - LENGTH_MS[window] }] : [];
  });
  const full = windows.filter(({ percent, beganAt, resetsAt }) => limitPercent(percent / 100) >= 100 && beganAt <= hitAtMs && resetsAt > hitAtMs);
  if (full.length > 0) {
    const atMs = Math.max(...full.map(({ resetsAt }) => resetsAt));
    return { is: atMs > nowMs ? 'ahead' : 'passed', atMs };
  }
  return windows.some(({ beganAt }) => beganAt > hitAtMs) ? { is: 'passed', atMs: null } : { is: 'unknown' };
}

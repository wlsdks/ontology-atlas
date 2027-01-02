import type { LimitReset } from '@/features/agent-accounts';

/** Claude Code waits for a reset by itself only where it is less than a day away. */
const WAITS_BY_ITSELF_MS = 24 * 3_600_000;
/** How long it may take to go on by itself once the limit has reset. */
const STARTS_WITHIN_MS = 2 * 60_000;

/** How a task rests whose agent met its plan's limit. */
export type LimitRest =
  /** `passed`: the share of the wait that is over, from 0 to 1. */
  | { is: 'waits'; untilMs: number; passed: number; goesOnItself: boolean }
  /** The limit has reset, and Claude Code is about to go on. */
  | { is: 'starts' }
  /** The limit has reset, and nothing goes on without a press. */
  | { is: 'canGoOn' }
  | { is: 'unknown' };

export function limitRestOf(reset: LimitReset, hitAtMs: number, nowMs: number): LimitRest {
  if (reset.is === 'unknown') return { is: 'unknown' };
  const goesOnItself = reset.atMs !== null && reset.atMs - hitAtMs < WAITS_BY_ITSELF_MS;
  if (reset.is === 'ahead') return { is: 'waits', untilMs: reset.atMs, passed: Math.min(1, Math.max(0, (nowMs - hitAtMs) / (reset.atMs - hitAtMs))), goesOnItself };
  return goesOnItself && nowMs - reset.atMs! < STARTS_WITHIN_MS ? { is: 'starts' } : { is: 'canGoOn' };
}

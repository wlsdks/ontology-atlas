import { useLimitReset } from '@/features/agent-accounts';

import { limitRestOf, type LimitRest } from '../../../model/talk/limit-rest';

/** How a task on `account` rests since its agent met the limit at `hitAtMs`; `null` where it met none, and until the account is read. */
export function useLimitRest(account: string | null, hitAtMs: number | null): { rest: LimitRest; nowMs: number } | null {
  const told = useLimitReset(account, hitAtMs);
  return told === null || hitAtMs === null ? null : { rest: limitRestOf(told.reset, hitAtMs, told.nowMs), nowMs: told.nowMs };
}

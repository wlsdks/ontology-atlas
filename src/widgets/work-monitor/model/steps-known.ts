import { pidOfAgentKey } from '@/shared/lib/work-status/signals/running-board';

import type { HeldHand } from '@/shared/lib/work-status/signals/step-trail';

import type { MonitorSession } from './monitor-view';

/** A gap this short at the start is not said. */
const SLACK_MS = 20_000;

/**
 * From when every step of `sessions` and their subagents is known, when that is after both `fromMs`
 * and the start of the session that lacks the earlier ones; `null` when none is missing. A hand read
 * from its first record says 0. O(sessions x hands).
 */
export function stepsKnownFromMs(sessions: readonly MonitorSession[], hands: ReadonlyMap<string, HeldHand>, fromMs: number): number | null {
  const late = sessions.flatMap(({ agent }) => {
    const pid = pidOfAgentKey(agent.key);
    const missingUntilMs = Math.max(fromMs, agent.startedAtMs ?? 0) + SLACK_MS;
    return [...hands.values()].flatMap(hand => (hand.pid === pid && hand.knownSinceMs > missingUntilMs ? [hand.knownSinceMs] : []));
  });
  return late.length === 0 ? null : Math.max(...late);
}

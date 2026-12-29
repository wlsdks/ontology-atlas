import type { RunningAgent, RunningBoard, RunningGroupKey } from '@/shared/lib/work-status/signals/running-board';

import type { MonitorSession } from '../../model/monitor-view';

export interface ListRow extends MonitorSession {
  group: RunningGroupKey;
}

/** Its program runs, and no list tells what its session does: it is not said to work. */
export const isOnlyRunning = ({ state, isListed, tool }: RunningAgent): boolean => state === 'working' && !isListed && tool !== 'atlas';

const PLACE: Record<RunningAgent['state'], number> = {
  asks: 0,
  waitingApproval: 0,
  waitingAnswer: 0,
  failed: 1,
  quiet: 2,
  endedWithWork: 2,
  working: 3,
  finished: 4,
  idle: 5,
};

const waitSince = (agent: RunningAgent): number => agent.ask?.sinceMs ?? agent.lastSignAtMs ?? Number.MAX_SAFE_INTEGER;

/**
 * The rows of the list in order: needs you with the longest wait first, failed, quiet, working,
 * finished, idle, and inside each by number. O(sessions log sessions).
 */
export function listRowsOf(board: RunningBoard, sessions: readonly MonitorSession[]): ListRow[] {
  const byAgent = new Map(sessions.map(session => [session.agent.key, session]));
  const rows = board.groups.flatMap(group =>
    group.agents.flatMap(agent => {
      const session = byAgent.get(agent.key);
      return session ? [{ ...session, agent, group: group.key }] : [];
    }),
  );
  const waitOrder = (row: ListRow) => (row.group === 'needsYou' ? waitSince(row.agent) : 0);
  return rows.sort((a, b) => PLACE[a.agent.state] - PLACE[b.agent.state] || waitOrder(a) - waitOrder(b) || a.number - b.number);
}

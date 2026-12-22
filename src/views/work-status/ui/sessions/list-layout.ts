import type { RunningAgent, RunningBoard, RunningGroupKey, RunningSubagent } from '@/shared/lib/work-status/signals/running-board';

import type { MonitorSession } from '../../model/monitor-view';

export type ListSize = 's' | 'm' | 'w';

interface ListForm {
  /** The pane's width in px. */
  width: number;
  /** Air above and below a row, in px. */
  air: number;
  /** The same while a wait shows. */
  airWaiting: number;
  subagents: number;
}

export const LIST_FORM: Record<ListSize, ListForm> = {
  s: { width: 344, air: 0, airWaiting: 0, subagents: 3 },
  m: { width: 400, air: 12, airWaiting: 6, subagents: 3 },
  w: { width: 500, air: 20, airWaiting: 20, subagents: 5 },
};

/** Over this many sessions a row takes two lines. */
const FULL_ROWS_UP_TO = 5;
export const isDense = (rows: number): boolean => rows > FULL_ROWS_UP_TO;

export interface ListRow extends MonitorSession {
  group: RunningGroupKey;
}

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

/** `rows` in the order `keys` had them, so a row that changed state keeps its place under the pointer. */
export function inOrderOf(rows: readonly ListRow[], keys: readonly string[]): ListRow[] {
  const place = new Map(keys.map((key, index) => [key, index]));
  const at = (row: ListRow) => place.get(row.key) ?? keys.length;
  return rows.toSorted((a, b) => at(a) - at(b));
}

/** The waits the list does not show as waiting rows, longest first. */
export const undrawnWaits = (waits: readonly MonitorSession[], rows: readonly ListRow[]): MonitorSession[] => {
  const drawn = new Set(rows.filter(row => row.group === 'needsYou').map(row => row.key));
  return waits.filter(wait => !drawn.has(wait.key));
};

/** The subagent lines a row has room for: those that wait, failed or are quiet first, then those with a step running. */
export function shownSubagents(subagents: readonly RunningSubagent[], room: number): { shown: RunningSubagent[]; more: number } {
  const rank = (subagent: RunningSubagent) => (subagent.lifted ? 0 : subagent.step?.running ? 1 : 2);
  const shown = subagents
    .toSorted((a, b) => rank(a) - rank(b) || a.number - b.number)
    .slice(0, room)
    .sort((a, b) => a.number - b.number);
  return { shown, more: subagents.length - shown.length };
}

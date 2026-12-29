import { useMemo } from 'react';

import { boardAgents, type HandSigns, type RunningBoard, type RunningBoardInput } from '@/shared/lib/work-status/signals/running-board';
import type { AgentSessionRow, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

import type { MonitorSession } from './monitor-view';
import { useRunningBoard } from './use-running-board';

/** The sessions of tasks Atlas started outside the repository, drawn on Work alone; each one's `worktreeId` is its task. */
export interface TaskSessions {
  board: RunningBoard;
  sessions: readonly MonitorSession[];
}

const NO_HANDS: ReadonlyMap<number, HandSigns> = new Map();
const NO_ACTIVITY: RunningBoardInput['activity'] = new Map();

/** A session's folder as the board wants one. Nothing but its id is known here, and nothing else is said of it. */
const placeOf = (id: string): WorktreeRow => ({
  id, path: '', branch: null, head: null, mainCheckout: false, missing: false, standing: 'unknown', ahead: null, lastCommitAt: null, lastCommitAuthor: null, lock: null, agentProcesses: [],
});

/**
 * A task's agent stands in another repository than the one Monitor reads, so it is judged by the same rules on a
 * board of its own: no other tab counts it, numbers it or gives it a colour.
 */
export function useTaskSessions(rows: readonly AgentSessionRow[], { nowMs, commandReads, seen }: Pick<RunningBoardInput, 'nowMs' | 'commandReads' | 'seen'>, namesOn: boolean): TaskSessions {
  const input = useMemo<RunningBoardInput>(
    () => ({ nowMs, commandReads, seen, sessions: rows, worktrees: [...new Set(rows.map(row => row.worktreeId))].map(placeOf), activity: NO_ACTIVITY, pulse: null, waits: [], turns: [] }),
    [nowMs, commandReads, seen, rows],
  );
  const board = useRunningBoard(input, NO_HANDS, namesOn);
  return useMemo(() => {
    // One that ended has no program any more; the task's own terminal says so.
    const running = boardAgents(board).filter(agent => agent.pid !== null);
    return { board, sessions: running.map(agent => ({ key: `task:${agent.worktreeId}:${agent.key}`, number: 0, hue: null, agent, name: agent.name ?? '', endedAtMs: null, toolUsesPer20s: agent.toolUsesPer20s, workedIn: agent.worktreeIds })) };
  }, [board]);
}

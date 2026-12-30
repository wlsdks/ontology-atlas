import type { MonitorSession } from '@/widgets/work-monitor';

/**
 * One card a task: each Continue runs a new program, and the ones that ended before it stand for the same work.
 * O(sessions).
 */
export function sessionCardsOf(sessions: readonly MonitorSession[], selected: string | null): MonitorSession[] {
  const workOf = ({ name, agent }: MonitorSession) => JSON.stringify([name, agent.tool, agent.worktreeId]);
  const newest = new Map<string, number>();
  for (const session of sessions) newest.set(workOf(session), Math.max(session.number, newest.get(workOf(session)) ?? 0));
  const isGone = ({ agent, endedAtMs }: MonitorSession) => agent.pid === null || endedAtMs !== null;
  return sessions.filter((session) => !isGone(session) || session.key === selected || session.number === newest.get(workOf(session)));
}

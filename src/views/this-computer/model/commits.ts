import type { Monitor, MonitorSession } from '@/widgets/work-monitor';

import type { TimeWindow } from './record';

/** As long as a session's steps are held. */
const HELD_MS = 15 * 60_000;

export interface CommitMade {
  hash: string;
  subject: string;
  atMs: number;
  /** Who works alone in its worktree since before it; `null` when Git does not say who made it. */
  session: MonitorSession | null;
}

/** Commits made in the window, oldest first, each once; the base branch's own are never counted. O(commits + worktrees x sessions). */
export function commitsMade({ sessions, activity }: Pick<Monitor, 'sessions' | 'activity'>, { fromMs, toMs }: TimeWindow): CommitMade[] {
  const made = new Map<string, CommitMade>();
  for (const [id, read] of activity) {
    if (read.onBase) continue;
    const there = sessions.filter(({ agent }) => agent.worktreeId === id || agent.worktreeIds.includes(id));
    const alone = there.length === 1 && there[0]!.agent.worktreeId === id ? there[0]! : null;
    for (const { hash, subject, at } of read.commits ?? []) {
      const atMs = (at ?? 0) * 1000;
      if (atMs < fromMs || atMs > toMs) continue;
      const session = alone !== null && atMs >= (alone.agent.startedAtMs ?? 0) ? alone : null;
      if (session !== null || !made.has(hash)) made.set(hash, { hash, subject, atMs, session });
    }
  }
  return [...made.values()].sort((a, b) => a.atMs - b.atMs);
}

/** What `session` made alone while its steps are still held; the same list while nothing new was read in the same minute. */
export const commitsOf = (session: MonitorSession, read: Pick<Monitor, 'sessions' | 'activity'>, minuteMs: number): CommitMade[] =>
  commitsMade(read, { fromMs: minuteMs - HELD_MS, toMs: Infinity }).filter((made) => made.session?.key === session.key);

import type { HeardFrom } from '@/shared/contract/work-status';

/** A session by its program, with the messages other sessions sent it in the last 15 minutes. */
export interface TalkingSession {
  key: string;
  name: string;
  pid: number | null;
  heardFrom: readonly HeardFrom[];
}

/** What one line and another wrote to each other in the last 15 minutes. */
export interface Talk {
  key: string;
  name: string;
  lastAtMs: number;
  sent: number;
  received: number;
}

/** By line, whom it wrote with, the latest first. A sender that has no line is left out. O(messages + lines). */
export function talksOf(sessions: readonly TalkingSession[]): Map<string, Talk[]> {
  const byPid = new Map(sessions.flatMap((session) => (session.pid === null ? [] : [[session.pid, session] as const])));
  const talks = new Map<string, Map<string, Talk>>();
  const add = (own: TalkingSession, other: TalkingSession, atMs: number, way: 'sent' | 'received') => {
    const all = talks.get(own.key) ?? new Map<string, Talk>();
    talks.set(own.key, all);
    const talk = all.get(other.key) ?? { key: other.key, name: other.name, lastAtMs: atMs, sent: 0, received: 0 };
    all.set(other.key, { ...talk, lastAtMs: Math.max(talk.lastAtMs, atMs), [way]: talk[way] + 1 });
  };
  for (const session of sessions) {
    for (const { fromPid, atMs } of session.heardFrom) {
      const sender = byPid.get(fromPid);
      if (!sender || sender.key === session.key) continue;
      add(session, sender, atMs, 'received');
      add(sender, session, atMs, 'sent');
    }
  }
  return new Map([...talks].map(([key, all]) => [key, [...all.values()].toSorted((a, b) => b.lastAtMs - a.lastAtMs)]));
}

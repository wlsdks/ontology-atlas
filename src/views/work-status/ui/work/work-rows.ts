import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import type { Monitor } from '../../model/monitor-view';
import { listRowsOf, type ListRow } from '../sessions/list-layout';

export type WorkRow =
  /** `session` is the task's agent as Monitor reads it, once it does. */
  | { kind: 'task'; key: string; task: StartedTask; session: ListRow | null }
  /** An agent started elsewhere that waits for the person: it stands among the tasks while it does. */
  | { kind: 'session'; key: string; session: ListRow };

export interface WorkRows {
  rows: WorkRow[];
  /** Agents started elsewhere that wait for nothing. */
  elsewhere: ListRow[];
}

export const waitsForPerson = (session: ListRow | null): session is ListRow => session !== null && session.group === 'needsYou' && session.agent.ask !== null;

const trimSlash = (path: string) => path.replace(/\/+$/, '');
/** A wait nobody saw begin stands after those with a time: a guess would put a new one before an older. */
const waitingSince = ({ session }: WorkRow): number => (waitsForPerson(session) ? (session.agent.ask?.sinceMs ?? Number.MAX_SAFE_INTEGER) : Infinity);

/**
 * The rows of the list: who waits first, the longest wait before the others, then the tasks from the
 * newest start to the oldest, so a row's place says nothing that changes while its agent works.
 */
export function workRowsOf(tasks: readonly StartedTask[], { board, sessions, worktrees }: Pick<Monitor, 'board' | 'sessions' | 'worktrees'>): WorkRows {
  const folderOf = new Map(worktrees.map(({ id, path }) => [id, trimSlash(path)]));
  const inFolder = new Map<string, ListRow[]>();
  const listed = listRowsOf(board, sessions);
  for (const row of listed) {
    const folder = row.agent.worktreeId === null ? null : (folderOf.get(row.agent.worktreeId) ?? row.agent.folder);
    if (folder) inFolder.set(trimSlash(folder), [...(inFolder.get(trimSlash(folder)) ?? []), row]);
  }
  const ofTask = new Set<ListRow>();
  const rows: WorkRow[] = tasks.map((task) => {
    const here = (inFolder.get(trimSlash(task.folder)) ?? []).filter((row) => row.agent.hosted === null && row.agent.tool !== 'atlas');
    here.forEach((row) => ofTask.add(row));
    // The board puts who needs the person first and an ended session last.
    const session = here.find((row) => row.endedAtMs === null) ?? null;
    return { kind: 'task', key: task.id, task, session };
  });
  const others = listed.filter((row) => !ofTask.has(row));
  rows.push(...others.filter(waitsForPerson).map((session): WorkRow => ({ kind: 'session', key: session.key, session })));
  const startedAt = (row: WorkRow) => (row.kind === 'task' ? row.task.startedAt : 0);
  return {
    rows: rows.sort((a, b) => {
      const [waitA, waitB] = [waitingSince(a), waitingSince(b)];
      return waitA === waitB ? startedAt(b) - startedAt(a) : waitA - waitB;
    }),
    elsewhere: others.filter((row) => !waitsForPerson(row)),
  };
}

/** `rows` in the order `keys` had them, so none moves under the person's hand; a new one stands last. */
export function inHeldOrder(rows: readonly WorkRow[], keys: readonly string[]): WorkRow[] {
  const place = new Map(keys.map((key, index) => [key, index]));
  return rows.toSorted((a, b) => (place.get(a.key) ?? keys.length) - (place.get(b.key) ?? keys.length));
}

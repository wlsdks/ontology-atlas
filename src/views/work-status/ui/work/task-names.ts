import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import type { Monitor, MonitorSession } from '../../model/monitor-view';
import { sessionKeysOf, workRowsOf, type WorkRow } from './work-rows';

/** The branch's own words, for a task nobody named. */
const branchWords = (branch: string) => (branch.split('/').at(-1) ?? branch).replaceAll('-', ' ');

export const rowNameOf = (row: WorkRow): string => (row.kind === 'session' ? row.session.name : row.task.name || row.task.title || row.session?.name || branchWords(row.task.branch));

/** Beside the list a task's agent has the task's name, as in it, and keeps it once it ended: the key of each session with that name. */
export const taskNamesOf = (rows: readonly WorkRow[], monitor: Monitor): [string, string][] =>
  rows.flatMap((row) => (row.kind === 'task' ? sessionKeysOf(row, monitor).map((key): [string, string] => [key, rowNameOf(row)]) : []));

export function withNames(monitor: Monitor, names: readonly [string, string][]): Monitor {
  const nameOf = new Map(names);
  const renamed = <Session extends MonitorSession>(session: Session): Session => {
    const name = nameOf.get(session.key) ?? session.name;
    return name === session.name ? session : { ...session, name };
  };
  return { ...monitor, sessions: monitor.sessions.map(renamed), selected: monitor.selected && renamed(monitor.selected) };
}

export const withTaskNames = (monitor: Monitor, tasks: readonly StartedTask[]): Monitor => withNames(monitor, taskNamesOf(workRowsOf(tasks, monitor, {}).rows, monitor));

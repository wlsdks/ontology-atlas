import { useEffect, useState } from 'react';

import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { startedWorkLink } from '@/shared/lib/started-work/tauri-started-work-link';
import { hasEnded, rowNameOf } from '@/widgets/work-monitor';

/** A task Atlas started, called by the name its row in Work has. */
export interface NamedTask {
  id: string;
  name: string;
}

/** The task of each folder; where two share one, the one whose agent runs. */
export function tasksByFolder(tasks: readonly StartedTask[]): ReadonlyMap<string, NamedTask> {
  const runningLast = tasks.toSorted((a, b) => Number(hasEnded(b)) - Number(hasEnded(a)));
  return new Map(runningLast.map((task) => [task.folder, { id: task.id, name: rowNameOf({ kind: 'task', key: task.id, task, session: null, here: [] }) }]));
}

/** The tasks Atlas started, asked once per visit; `null` until told, and none where the list cannot be read. */
export function useTasksByFolder(): ReadonlyMap<string, NamedTask> | null {
  const [byFolder, setByFolder] = useState<ReadonlyMap<string, NamedTask> | null>(null);
  useEffect(() => {
    let isCurrent = true;
    startedWorkLink.list()
      .then((list) => (list.is === 'done' ? list.value : []))
      .catch((): StartedTask[] => [])
      .then((tasks) => { if (isCurrent) setByFolder(tasksByFolder(tasks)); });
    return () => { isCurrent = false; };
  }, []);
  return byFolder;
}

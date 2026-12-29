import { useEffect, useState } from 'react';

import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { startedWorkLink } from '@/shared/lib/started-work/tauri-started-work-link';
import { hasEnded, rowNameOf } from '@/widgets/work-monitor';

/** Each task's name as its row in Work has it, by the folder it works in; where two share one, that of the one whose agent runs. */
export function taskNamesByFolder(tasks: readonly StartedTask[]): ReadonlyMap<string, string> {
  const runningLast = tasks.toSorted((a, b) => Number(hasEnded(b)) - Number(hasEnded(a)));
  return new Map(runningLast.map((task) => [task.folder, rowNameOf({ kind: 'task', key: task.id, task, session: null, here: [] })]));
}

/** The names of the tasks Atlas started, asked once per visit; `null` until told, and none where the list cannot be read. */
export function useTaskNamesByFolder(): ReadonlyMap<string, string> | null {
  const [names, setNames] = useState<ReadonlyMap<string, string> | null>(null);
  useEffect(() => {
    let isCurrent = true;
    startedWorkLink.list()
      .then((list) => (list.is === 'done' ? list.value : []))
      .catch((): StartedTask[] => [])
      .then((tasks) => { if (isCurrent) setNames(taskNamesByFolder(tasks)); });
    return () => { isCurrent = false; };
  }, []);
  return names;
}

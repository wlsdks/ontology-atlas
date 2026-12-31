import { useEffect, useSyncExternalStore } from 'react';

import type { AgentStanding } from '@/shared/contract/task-asks';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { settleTaskEnd, startedWorkEnds } from '@/shared/lib/started-work/tauri-started-work-link';

import { createTaskEnds, type TaskEnds } from '../../model/work/task-ends';
import { workDesk } from './desk';

/** This page's one: leaving Work and coming back finds the last answer. */
const taskEnds = createTaskEnds({
  ask: startedWorkEnds,
  settle: async (...press) => {
    const pressed = await settleTaskEnd(...press);
    return pressed.kind === 'ok' && pressed.value[0]?.kind === 'done';
  },
});

/**
 * What came of each task. Asked as Work opens, as its list of tasks changes, and as the stream of the tasks'
 * agents tells that one works or rests anew: an end is noted before the stream tells of it.
 */
export function useTaskEnds(tasks: readonly StartedTask[], standings: Readonly<Record<string, AgentStanding>>): { ends: TaskEnds; settle: typeof taskEnds.settle; /** An answer came since Atlas opened. */ isTold: boolean } {
  const ends = useSyncExternalStore(taskEnds.subscribe, taskEnds.read, taskEnds.read);
  const listed = tasks.map(({ id }) => id).sort().join('\n');
  const stand = Object.values(standings).map(({ terminal, stands, turnEndedAt }) => `${terminal} ${stands} ${turnEndedAt ?? ''}`).sort().join('\n');
  useEffect(() => {
    if (listed !== '') void taskEnds.want();
  }, [listed, stand]);
  // Rust calls a task that began with a greeting by the first request its agent hears, and the list is asked for it.
  const hasUnnamed = tasks.some(({ title, branch }) => title === branch);
  useEffect(() => {
    if (hasUnnamed) void workDesk.refresh();
  }, [hasUnnamed, stand]);
  return { ends, settle: taskEnds.settle, isTold: taskEnds.isTold() };
}

import type { FolderPlace, StartedTask } from '@/shared/lib/started-work/started-work-link';

import type { Refusal } from '../start-boxes';

/** Why a task that Atlas cut off does not go on. */
export type WhyNot =
  | { is: 'place'; place: Exclude<FolderPlace, { is: 'there' }> }
  /** Its conversation runs in another app, and would be open twice. */
  | { is: 'elsewhere' }
  | { is: 'accountGone' }
  | { is: 'noConversation' }
  | { is: 'signIn' }
  | { is: 'limit'; most: number }
  | { is: 'refused'; why: Refusal };

export interface NotOpened {
  task: string;
  why: WhyNot;
}

export interface CutOffTasks {
  /** Their agent was at work as Atlas closed, so it is told to go on. */
  atWork: string[];
  atRest: string[];
  left: NotOpened[];
}

/** What is known before a press; a press may still be refused. */
function whyNotOf(task: StartedTask, isElsewhere: boolean): WhyNot | null {
  if (task.place !== null && task.place.is !== 'there') return { is: 'place', place: task.place };
  if (isElsewhere) return { is: 'elsewhere' };
  if (task.account?.folderIsThere === false) return { is: 'accountGone' };
  // One Claude Code removed would begin anew, which goes on with nothing.
  if (task.account?.conversation === 'otherFolder' || task.account?.conversation === 'removed') return { is: 'noConversation' };
  return task.canContinue ? null : { is: 'refused', why: { is: 'busy' } };
}

/** The tasks Atlas cut off as it closed and nobody settled since. `failed`: why a press opened one already tried. */
export function cutOffTasksOf(tasks: readonly StartedTask[], { runsElsewhere, failed }: { runsElsewhere: (task: StartedTask) => boolean; failed: ReadonlyMap<string, WhyNot> }): CutOffTasks {
  const all: CutOffTasks = { atWork: [], atRest: [], left: [] };
  for (const task of tasks) {
    if (task.cutOff === null) continue;
    const why = whyNotOf(task, runsElsewhere(task)) ?? failed.get(task.id);
    if (why) all.left.push({ task: task.id, why });
    else all[task.cutOff].push(task.id);
  }
  // What was only just tried stands under what was known before.
  return { ...all, left: all.left.toSorted((a, b) => Number(failed.has(a.task)) - Number(failed.has(b.task))) };
}

/** A press again may open it: the person can end a terminal, or sign in. */
export const mayOpenAgain = ({ why }: NotOpened): boolean => why.is === 'limit' || why.is === 'signIn';

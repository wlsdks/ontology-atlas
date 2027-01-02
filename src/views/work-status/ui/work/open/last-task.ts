import { useEffect } from 'react';

import { readStoredJson, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import type { Side } from '../../../model/work/side-by-side';
import { NEW_TASK } from '../../../model/work/start-boxes';
import type { DeskState } from '../../../model/work/work-desk';

const KEY = 'work-last-task';
const KEY_OF_TWO = 'work-last-two';

/** The task last in front, by its conversation, which a work kept by an older build still has after a restart of Atlas. */
const keepLastTask = ({ session }: StartedTask): void => void writeStoredJson(KEY, session);

export function lastTaskOf(kept: unknown, tasks: readonly StartedTask[]): StartedTask | null {
  if (typeof kept !== 'string') return null;
  return tasks.find(({ session, otherConversation }) => session === kept || otherConversation?.session === kept) ?? null;
}

/** Two tasks that stood side by side; `side` is where the one without the keyboard stood. */
export interface LastTwo {
  open: string;
  beside: string;
  side: Side;
}

/** The two as they stand now, in place of their conversations; `null` where one is gone. */
export function lastTwoOf(kept: unknown, tasks: readonly StartedTask[]): LastTwo | null {
  const { open, beside, side } = (kept ?? {}) as Partial<LastTwo>;
  const [one, other] = [lastTaskOf(open, tasks), lastTaskOf(beside, tasks)];
  return one && other && one.id !== other.id && (side === 'first' || side === 'second') ? { open: one.id, beside: other.id, side } : null;
}

export const readLastTask = (): unknown => readStoredJson(KEY);
export const readLastTwo = (): unknown => readStoredJson(KEY_OF_TWO);

export function useKeepLastTask(task: StartedTask | null, { isPlaced, open, beside, tasks }: Pick<DeskState, 'isPlaced' | 'open' | 'beside' | 'tasks'>): void {
  useEffect(() => {
    if (task) keepLastTask(task);
  }, [task]);
  const sessionOf = (id: string | null | undefined) => tasks?.find((one) => one.id === id)?.session ?? null;
  const other = sessionOf(beside?.task);
  const own = sessionOf(open === NEW_TASK ? beside?.away : open);
  const side = beside?.side;
  // A terminal of the task itself ends with Atlas, so only two tasks are kept.
  const areTwo = other !== null && own !== null && own !== other;
  useEffect(() => {
    if (isPlaced) writeStoredJson(KEY_OF_TWO, areTwo ? { open: own, beside: other, side } : null);
  }, [isPlaced, areTwo, own, other, side]);
}

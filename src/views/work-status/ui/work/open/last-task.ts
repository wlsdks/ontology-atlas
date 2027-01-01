import { useEffect } from 'react';

import { readStoredJson, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

const KEY = 'work-last-task';

/** The task last in front, by its conversation, which a work kept by an older build still has after a restart of Atlas. */
const keepLastTask = ({ session }: StartedTask): void => void writeStoredJson(KEY, session);

export function lastTaskOf(kept: unknown, tasks: readonly StartedTask[]): StartedTask | null {
  if (typeof kept !== 'string') return null;
  return tasks.find(({ session, otherConversation }) => session === kept || otherConversation?.session === kept) ?? null;
}

export const readLastTask = (): unknown => readStoredJson(KEY);

export function useKeepLastTask(task: StartedTask | null): void {
  useEffect(() => {
    if (task) keepLastTask(task);
  }, [task]);
}

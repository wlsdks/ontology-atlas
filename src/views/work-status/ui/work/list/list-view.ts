import { useSyncExternalStore } from 'react';

import { readStoredJson, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';
import { definePreference } from '@/shared/lib/preferences/preference-storage/define-preference';
import { onOffPreference } from '@/shared/lib/preferences/preference-storage/on-off-preference';

export const listGrouping = definePreference<'project' | 'state'>({ key: 'work-list-grouping', values: ['project', 'state'], fallback: 'project' });
export const listShowsResting = onOffPreference('work-list-resting', true);
export const listShowsOutside = onOffPreference('work-list-outside', true);

/** In what order tasks stand under their project: who waits for the person first, or from the newest, where a row never moves by itself. */
export const taskOrder = definePreference<'waiting' | 'newest'>({ key: 'work-list-task-order', values: ['waiting', 'newest'], fallback: 'waiting' });

const NONE: readonly string[] = [];
const isPaths = (kept: unknown): kept is string[] => Array.isArray(kept) && kept.every((path) => typeof path === 'string');

/** Paths of projects this computer keeps for the list. */
function keptPaths(key: string) {
  let paths: readonly string[] | null = null;
  const listeners = new Set<() => void>();
  const read = (): readonly string[] => {
    if (paths === null) {
      const kept = readStoredJson(key);
      paths = isPaths(kept) ? kept : NONE;
    }
    return paths;
  };
  const write = (next: readonly string[]) => {
    paths = next;
    writeStoredJson(key, next);
    for (const listener of listeners) listener();
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  return {
    write,
    toggle: (path: string) => write(read().includes(path) ? read().filter((one) => one !== path) : [...read(), path]),
    use: (): readonly string[] => useSyncExternalStore(subscribe, read, () => NONE),
  };
}

/** The projects whose rows are folded away under their name. */
export const foldedProjects = keptPaths('work-list-folded');
/** The order the person gave the projects. One that is not in it stands after them, in its folder's order. */
export const projectOrder = keptPaths('work-list-project-order');
/** The projects the person took out of the list. */
export const hiddenProjects = keptPaths('work-list-hidden');

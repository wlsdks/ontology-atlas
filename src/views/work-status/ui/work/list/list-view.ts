import { useSyncExternalStore } from 'react';

import { readStoredJson, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';
import { definePreference } from '@/shared/lib/preferences/preference-storage/define-preference';
import { onOffPreference } from '@/shared/lib/preferences/preference-storage/on-off-preference';

import type { ProjectFolder } from './project-folders';

export const listGrouping = definePreference<'project' | 'state'>({ key: 'work-list-grouping', values: ['project', 'state'], fallback: 'project' });
export const listShowsResting = onOffPreference('work-list-resting', true);
export const listShowsOutside = onOffPreference('work-list-outside', true);

/** In what order tasks stand under their project: who waits for the person first, or from the newest, where a row never moves by itself. */
export const taskOrder = definePreference<'waiting' | 'newest'>({ key: 'work-list-task-order', values: ['waiting', 'newest'], fallback: 'waiting' });

const isPaths = (kept: unknown): kept is readonly string[] => Array.isArray(kept) && kept.every((path) => typeof path === 'string');
const isFolder = (kept: unknown): kept is ProjectFolder => {
  if (typeof kept !== 'object' || kept === null) return false;
  const { id, name, projects } = kept as Record<string, unknown>;
  return typeof id === 'string' && typeof name === 'string' && isPaths(projects);
};
const areFolders = (kept: unknown): kept is readonly ProjectFolder[] => Array.isArray(kept) && kept.every(isFolder);

/** What this computer keeps of the list as a row of `Item`. */
function keptList<Item>(key: string, isKept: (kept: unknown) => kept is readonly Item[]) {
  const none: readonly Item[] = [];
  let items: readonly Item[] | null = null;
  const listeners = new Set<() => void>();
  const read = (): readonly Item[] => {
    if (items === null) {
      const kept = readStoredJson(key);
      items = isKept(kept) ? kept : none;
    }
    return items;
  };
  const write = (next: readonly Item[]) => {
    items = next;
    writeStoredJson(key, next);
    for (const listener of listeners) listener();
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  return { read, write, use: (): readonly Item[] => useSyncExternalStore(subscribe, read, () => none) };
}

function keptPaths(key: string) {
  const kept = keptList(key, isPaths);
  return { ...kept, toggle: (path: string) => kept.write(kept.read().includes(path) ? kept.read().filter((one) => one !== path) : [...kept.read(), path]) };
}

/** The projects whose rows are folded away under their name, and the folders whose projects are. */
export const foldedProjects = keptPaths('work-list-folded');
/** The order the person gave the projects. One that is not in it stands after them, in its folder's order. */
export const projectOrder = keptPaths('work-list-project-order');
/** The projects the person took out of the list. */
export const hiddenProjects = keptPaths('work-list-hidden');
/** The folders the person sorts projects into. */
export const projectFolders = keptList('work-list-project-folders', areFolders);

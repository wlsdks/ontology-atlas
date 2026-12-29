import { useSyncExternalStore } from 'react';

import { readStoredJson, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';
import { definePreference } from '@/shared/lib/preferences/preference-storage/define-preference';
import { onOffPreference } from '@/shared/lib/preferences/preference-storage/on-off-preference';

export const listGrouping = definePreference<'project' | 'state'>({ key: 'work-list-grouping', values: ['project', 'state'], fallback: 'project' });
export const listShowsResting = onOffPreference('work-list-resting', true);
export const listShowsOutside = onOffPreference('work-list-outside', true);

const FOLDED_KEY = 'work-list-folded';
const NONE: readonly string[] = [];
const isPaths = (kept: unknown): kept is string[] => Array.isArray(kept) && kept.every((path) => typeof path === 'string');

let folded: readonly string[] | null = null;
const listeners = new Set<() => void>();
function readFolded(): readonly string[] {
  if (folded === null) {
    const kept = readStoredJson(FOLDED_KEY);
    folded = isPaths(kept) ? kept : NONE;
  }
  return folded;
}

/** The projects whose rows are folded away under their name, by path. */
export const foldedProjects = {
  toggle(path: string) {
    const before = readFolded();
    folded = before.includes(path) ? before.filter((one) => one !== path) : [...before, path];
    writeStoredJson(FOLDED_KEY, folded);
    for (const listener of listeners) listener();
  },
  use: (): readonly string[] =>
    useSyncExternalStore((listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    }, readFolded, () => NONE),
};

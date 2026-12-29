import { useSyncExternalStore } from 'react';

import { readStoredJson, writeStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';
import { notifyPreferenceChange, subscribeToPreferenceChange } from '@/shared/lib/preferences/preference-storage/preference-change-event';
import { createStoredSnapshot } from '@/shared/lib/preferences/preference-storage/stored-snapshot';

const STORAGE_KEY = 'ontology-atlas:git-project-tabs:v1';
const NONE: readonly string[] = [];

function parse(): readonly string[] {
  const stored = readStoredJson(STORAGE_KEY);
  return Array.isArray(stored) ? [...new Set(stored.filter((key): key is string => typeof key === 'string'))] : NONE;
}

const read = createStoredSnapshot(STORAGE_KEY, NONE, parse);

/** Which projects have a tab on Git, and their order: keys of the folder records, never the folders. */
export const projectTabOrder = {
  read,
  write(keys: readonly string[]) {
    const before = read();
    if (keys.length === before.length && keys.every((key, index) => key === before[index])) return;
    writeStoredJson(STORAGE_KEY, keys);
    notifyPreferenceChange();
  },
  use: () => useSyncExternalStore(subscribeToPreferenceChange, read, () => NONE),
};

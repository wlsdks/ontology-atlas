import { useCallback, useSyncExternalStore } from 'react';

import { notifyPreferenceChange, subscribeToPreferenceChange } from './preference-storage/preference-change-event';
import { parseStoredJson, readStoredText, removeStoredText, writeStoredJson } from './preference-storage/browser-storage';

/**
 * The folders whose large organization a person lays out freely instead of seeing every unit at once,
 * by root path, on this computer. A folder small enough for the free map asks nothing of it.
 */
const KEY = 'ontology-atlas:organization-map-free:v1';

export function parseFreeRoots(raw: string | null): readonly string[] {
  const parsed = raw ? parseStoredJson(raw) : null;
  return Array.isArray(parsed) ? parsed.filter((root): root is string => typeof root === 'string') : [];
}

export function writeIsLaidOutFreely(rootPath: string, isFree: boolean): void {
  if (typeof window === 'undefined') return;
  const others = parseFreeRoots(readStoredText(KEY)).filter((root) => root !== rootPath);
  const roots = isFree ? [...others, rootPath] : others;
  if (roots.length === 0) removeStoredText(KEY);
  else writeStoredJson(KEY, roots);
  notifyPreferenceChange();
}

export function useIsLaidOutFreely(rootPath: string | null): boolean {
  const getSnapshot = useCallback(() => rootPath !== null && parseFreeRoots(readStoredText(KEY)).includes(rootPath), [rootPath]);
  return useSyncExternalStore(subscribeToPreferenceChange, getSnapshot, () => false);
}

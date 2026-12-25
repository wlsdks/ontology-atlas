import { useCallback, useSyncExternalStore } from 'react';

import { notifyPreferenceChange, subscribeToPreferenceChange } from './preference-storage/preference-change-event';
import { parseStoredJson, readStoredText, writeStoredJson } from './preference-storage/browser-storage';

/**
 * Who signs the answers a person gives on Teach the AI, which jobs they used last, and in which a text
 * with blank lines is several cases, per folder, on this computer. One JSON object keyed by the folder's root path, as the person's seat is kept
 * (`organization-seat-preference.ts`); the folder itself says none of it, so a teammate's copy inherits
 * nothing.
 */
const KEY = 'ontology-atlas:taught-jobs:v1';

export interface TaughtJobPreference {
  /** The person's own name, which every answer is signed with; `null` until the first one, and after its Undo. */
  signs: string | null;
  /** The jobs' paths in the folder, last used first, composed. */
  used: readonly string[];
  /** The composed paths of the jobs whose texts are cut at blank lines. */
  split: readonly string[];
}

const NONE: TaughtJobPreference = Object.freeze({ signs: null, used: Object.freeze([]) as readonly string[], split: Object.freeze([]) as readonly string[] });

/** A path as it is compared: a file name may arrive decomposed. */
export const composedPath = (path: string) => path.normalize('NFC');

const paths = (value: unknown) => (Array.isArray(value) ? value.filter((path): path is string => typeof path === 'string') : []);

function readAll(raw: string | null): Readonly<Record<string, TaughtJobPreference>> {
  const parsed = raw === null ? null : parseStoredJson(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const kept: Record<string, TaughtJobPreference> = {};
  for (const [root, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue;
    const { signs, used, split } = value as Record<string, unknown>;
    kept[root] = {
      signs: typeof signs === 'string' && signs.trim() ? signs : null,
      used: paths(used),
      split: paths(split),
    };
  }
  return kept;
}

/** Parsed once per stored string, so a reader gets the same value until it changes. */
let cached: { raw: string | null; all: Readonly<Record<string, TaughtJobPreference>> } = { raw: null, all: {} };

export function readTaughtJobPreference(rootPath: string): TaughtJobPreference {
  if (typeof window === 'undefined') return NONE;
  const raw = readStoredText(KEY);
  if (raw !== cached.raw) cached = { raw, all: readAll(raw) };
  return cached.all[rootPath] ?? NONE;
}

function write(rootPath: string, change: Partial<TaughtJobPreference>): void {
  if (typeof window === 'undefined') return;
  const mine = readTaughtJobPreference(rootPath);
  writeStoredJson(KEY, { ...cached.all, [rootPath]: { ...mine, ...change } });
  notifyPreferenceChange();
}

export function keepSignature(rootPath: string, signs: string | null): void {
  write(rootPath, { signs });
}

/** Puts `jobPath` first among the jobs used. */
export function noteJobUsed(rootPath: string, jobPath: string): void {
  const path = composedPath(jobPath);
  const { used } = readTaughtJobPreference(rootPath);
  if (used[0] === path) return;
  write(rootPath, { used: [path, ...used.filter((other) => other !== path)] });
}

/** Whether a text with blank lines is several cases of the job at `jobPath`. */
export function noteJobSplit(rootPath: string, jobPath: string, isSplit: boolean): void {
  const path = composedPath(jobPath);
  const others = readTaughtJobPreference(rootPath).split.filter((other) => other !== path);
  write(rootPath, { split: isSplit ? [...others, path] : others });
}

/** Forgets the job at `jobPath`, whose file was removed: another made there later starts anew. */
export function forgetJob(rootPath: string, jobPath: string): void {
  const path = composedPath(jobPath);
  const { used, split } = readTaughtJobPreference(rootPath);
  write(rootPath, { used: used.filter((other) => other !== path), split: split.filter((other) => other !== path) });
}

/** The name that signs in the folder at `rootPath`, or `null`. */
export function useSignature(rootPath: string): string | null {
  return useSyncExternalStore(
    subscribeToPreferenceChange,
    useCallback(() => readTaughtJobPreference(rootPath).signs, [rootPath]),
    () => null,
  );
}

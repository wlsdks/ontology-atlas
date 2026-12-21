import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { readOnOff, writeOnOff } from '@/shared/lib/preferences/preference-storage/on-off-preference';
import { subscribeToPreferenceChange } from '@/shared/lib/preferences/preference-storage/preference-change-event';
import { setStepsRead } from './tauri-work-status';

/**
 * On by default (owner decision of 2026-12-21): Atlas reads each session's and subagent's steps,
 * times, failed marks, question, task and context size every 5 s and keeps them in memory only.
 * The switch stops that read; the session list and its counts stay.
 */
const STEPS_READ_KEY = 'atlas.workStatus.stepsRead';
const DEFAULT_STEPS_READ = true;

/** The steps read's switch as a value, in the shape of the other work-status reads. */
export const stepsRead = {
  fallback: DEFAULT_STEPS_READ,
  read: (): boolean => readOnOff(STEPS_READ_KEY, DEFAULT_STEPS_READ),
  write: (value: boolean): void => writeOnOff(STEPS_READ_KEY, value),
  subscribe: subscribeToPreferenceChange,
};

export function writeStepsRead(value: boolean): void {
  stepsRead.write(value);
}

export function useStepsReadEnabled(): boolean {
  const getServerSnapshot = useCallback(() => stepsRead.fallback, []);
  return useSyncExternalStore(stepsRead.subscribe, stepsRead.read, getServerSnapshot);
}

/** Tells Rust the switch's value on mount and whenever it changes. */
export function useStepsReadSwitch(on: boolean): void {
  useEffect(() => {
    void setStepsRead(on);
  }, [on]);
}

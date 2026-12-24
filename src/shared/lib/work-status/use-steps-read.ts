import { useEffect } from 'react';

import { onOffPreference } from '@/shared/lib/preferences/preference-storage/on-off-preference';
import { setStepsRead } from './tauri-work-status';

/**
 * On by default (owner decision of 2026-12-21): Atlas reads each session's and subagent's steps,
 * times, failed marks, question, task and context size every 5 s and keeps them in memory only.
 * The switch stops that read; the session list and its counts stay.
 */
const STEPS_READ_KEY = 'atlas.workStatus.stepsRead';
const DEFAULT_STEPS_READ = true;

export const stepsRead = onOffPreference(STEPS_READ_KEY, DEFAULT_STEPS_READ);

export function writeStepsRead(value: boolean): void {
  stepsRead.write(value);
}

export function useStepsReadEnabled(): boolean {
  return stepsRead.use();
}

/** Tells Rust the switch's value on mount and whenever it changes. */
export function useStepsReadSwitch(on: boolean): void {
  useEffect(() => {
    void setStepsRead(on);
  }, [on]);
}

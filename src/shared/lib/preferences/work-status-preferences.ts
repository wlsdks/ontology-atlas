import { useCallback, useSyncExternalStore } from "react";
import { definePreference } from "./preference-storage/define-preference";
import { readOnOff, writeOnOff } from "./preference-storage/on-off-preference";
import { subscribeToPreferenceChange } from "./preference-storage/preference-change-event";

/**
 * On by default: the read runs the person's Claude Code with no network and writes nothing, and
 * without it no room can say a session waits. The setting exists to stop Atlas starting that program.
 */
const SESSION_LIST_READ_KEY = "atlas.workStatus.sessionListRead";
const DEFAULT_SESSION_LIST_READ = true;

/** On by default (decision of 2026-11-25): a name is what matches a room's session to its window. */
const SESSION_NAMES_KEY = "atlas.workStatus.sessionNames";
/** On by default: the pulse is what says "right now"; it counts changes and keeps no file name. */
const FILE_PULSE_KEY = "atlas.workStatus.filePulse";
/** On by default: memory, CPU and GPU use, read by program name and never by command line. */
const LOAD_READ_KEY = "atlas.workStatus.loadRead";
/** All three reads of the 2026-11-25 round start on; each switch stops its read. */
const DEFAULT_ROUND_READ = true;

/** One read's switch as a value: its default, a read, a write and the shared change event. */
function onOffRead(key: string, fallback: boolean) {
  return {
    fallback,
    read: (): boolean => readOnOff(key, fallback),
    write: (value: boolean): void => writeOnOff(key, value),
    subscribe: subscribeToPreferenceChange,
  };
}

export const sessionListRead = onOffRead(SESSION_LIST_READ_KEY, DEFAULT_SESSION_LIST_READ);
export const sessionNamesRead = onOffRead(SESSION_NAMES_KEY, DEFAULT_ROUND_READ);
export const filePulseRead = onOffRead(FILE_PULSE_KEY, DEFAULT_ROUND_READ);
export const loadRead = onOffRead(LOAD_READ_KEY, DEFAULT_ROUND_READ);

function useOnOff(read: ReturnType<typeof onOffRead>): boolean {
  const getServerSnapshot = useCallback(() => read.fallback, [read]);
  return useSyncExternalStore(subscribeToPreferenceChange, read.read, getServerSnapshot);
}

export function writeSessionListRead(value: boolean): void {
  sessionListRead.write(value);
}

export function useSessionListReadEnabled(): boolean {
  return useOnOff(sessionListRead);
}

export function writeSessionNamesRead(value: boolean): void {
  sessionNamesRead.write(value);
}

export function useSessionNamesEnabled(): boolean {
  return useOnOff(sessionNamesRead);
}

export function writeFilePulseRead(value: boolean): void {
  filePulseRead.write(value);
}

export function useFilePulseEnabled(): boolean {
  return useOnOff(filePulseRead);
}

export function writeLoadRead(value: boolean): void {
  loadRead.write(value);
}

export function useLoadReadEnabled(): boolean {
  return useOnOff(loadRead);
}

/** How the Workshop arranges what it reads: by folder (the building) or by session. */
export type WorkshopArrangement = "folder" | "session";

/** By folder by default; stores the last choice only once the person presses the switch, never a name or pid. */
export const workshopArrangement = definePreference<WorkshopArrangement>({
  key: "atlas.workStatus.arrangeBy",
  values: ["folder", "session"],
  fallback: "folder",
});

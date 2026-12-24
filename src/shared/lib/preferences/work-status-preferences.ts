import { onOffPreference } from "./preference-storage/on-off-preference";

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

export const sessionListRead = onOffPreference(SESSION_LIST_READ_KEY, DEFAULT_SESSION_LIST_READ);
export const sessionNamesRead = onOffPreference(SESSION_NAMES_KEY, DEFAULT_ROUND_READ);
export const filePulseRead = onOffPreference(FILE_PULSE_KEY, DEFAULT_ROUND_READ);
export const loadRead = onOffPreference(LOAD_READ_KEY, DEFAULT_ROUND_READ);

export function writeSessionListRead(value: boolean): void {
  sessionListRead.write(value);
}

export function useSessionListReadEnabled(): boolean {
  return sessionListRead.use();
}

export function writeSessionNamesRead(value: boolean): void {
  sessionNamesRead.write(value);
}

export function useSessionNamesEnabled(): boolean {
  return sessionNamesRead.use();
}

export function writeFilePulseRead(value: boolean): void {
  filePulseRead.write(value);
}

export function useFilePulseEnabled(): boolean {
  return filePulseRead.use();
}

export function writeLoadRead(value: boolean): void {
  loadRead.write(value);
}

export function useLoadReadEnabled(): boolean {
  return loadRead.use();
}

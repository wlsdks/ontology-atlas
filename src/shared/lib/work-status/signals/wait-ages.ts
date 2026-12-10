import type { StateSince } from './session-lines';

/** One wait as the header counts it. */
export interface WaitAge {
  pid: number;
  /** Whole minutes since the wait began, as this screen saw it. */
  minutes: number;
  /** The wait was under way when first seen, so its start is the session's: the age reads "about". */
  about: boolean;
}

/** A wait reads in the act colour from this many minutes. */
export const WAIT_ACT_MINUTES = 30;

const MS_PER_MINUTE = 60_000;
const isWait = (since: StateSince) => since.state === 'waitingApproval' || since.state === 'waitingAnswer';

/**
 * Each waiting session's age at `nowMs`, longest first, from what this screen has seen while open.
 * A wait whose start is unknown has no age and is left out. O(sessions log sessions).
 */
export function waitAgesOf(since: ReadonlyMap<number, StateSince>, nowMs: number): WaitAge[] {
  const ages: WaitAge[] = [];
  for (const [pid, state] of since) {
    if (!isWait(state) || state.sinceMs === null) continue;
    ages.push({ pid, minutes: Math.max(0, Math.floor((nowMs - state.sinceMs) / MS_PER_MINUTE)), about: state.sinceStart });
  }
  return ages.sort((a, b) => b.minutes - a.minutes || a.pid - b.pid);
}

/** What a talk is doing, as Moru needs it; every part may hold at once. */
export interface TalkFacts {
  waiting: boolean;
  failedUnread: boolean;
  doneUnread: boolean;
  /** Null while no turn runs. `newestStepAt` is the last thing the agent was seen to do, null where its steps are not told. */
  working: { startedAt: number; newestStepAt: number | null } | null;
}

export type MoruState = 'waiting' | 'failed' | 'done' | 'quiet' | 'working' | 'resting';

const MINUTE_MS = 60_000;

/** The one state he shows: what needs the person first, then what they have not read, then the work. Constant time. */
export function shownState(facts: TalkFacts, nowMs: number): MoruState {
  if (facts.waiting) return 'waiting';
  if (facts.failedUnread) return 'failed';
  if (facts.doneUnread) return 'done';
  if (!facts.working) return 'resting';
  const { newestStepAt } = facts.working;
  return newestStepAt !== null && quietMinutes(newestStepAt, nowMs) > 0 ? 'quiet' : 'working';
}

/** Whole minutes since the newest step. */
export function quietMinutes(newestStepAt: number, nowMs: number): number {
  return Math.max(0, Math.floor((nowMs - newestStepAt) / MINUTE_MS));
}

/** How long until the count of quiet minutes next changes, so one timer a minute is enough. */
export function msToNextQuietMinute(newestStepAt: number, nowMs: number): number {
  return (quietMinutes(newestStepAt, nowMs) + 1) * MINUTE_MS - (nowMs - newestStepAt);
}

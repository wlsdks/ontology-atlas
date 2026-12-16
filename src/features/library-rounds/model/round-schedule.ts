import { type MapCheckSchedule, type ScheduleRecord, isOntologyRoundKind, isRoundDue, nextDueAt } from '@/entities/library-round';

/**
 * One clock tick as a pure decision: one pass at a time, local rounds first, a missed window
 * runs once (`nextDueAt` is strictly after now), and a long gap is recorded as asleep.
 */

export const TICK_MS = 60_000;
const ASLEEP_AFTER_MS = 3 * TICK_MS;
/** A map check due this long starts on a busy computer too, so a Mac that is never idle is still checked. */
const MAP_CHECK_WAITS_AT_MOST_MS = 24 * 60 * TICK_MS;

export interface TickInput {
  rounds: readonly ScheduleRecord[];
  now: Date;
  /** When the runner last ticked, or null on the first tick of this app run. */
  lastTickAt: Date | null;
  /** True while a pass is in progress. */
  running: boolean;
  /** `enabled` can arrive with a clone; a round this Mac never allowed is never due here. */
  allowedHere: (round: ScheduleRecord) => boolean;
  ready?: (round: ScheduleRecord) => boolean;
  /** Whether this computer has room for a map check now; no other kind waits for it. */
  computerFree?: boolean;
  asleepAfterMs?: number;
}

export interface TickPlan {
  /** A gap to record before anything else, or null. */
  asleep: { from: Date; to: Date } | null;
  /** Rounds to run now, in order. Empty while a pass is running. */
  due: ScheduleRecord[];
  /** Due map checks held back by a busy computer: still due, and holding no turn. */
  waiting: MapCheckSchedule[];
}

export function planTick({ rounds, now, lastTickAt, running, allowedHere, ready = () => true, computerFree = true, asleepAfterMs = ASLEEP_AFTER_MS }: TickInput): TickPlan {
  // A folder with no automation has nothing a sleep could have held back, so no gap is recorded in it.
  const asleep =
    rounds.length > 0 && lastTickAt && now.getTime() - lastTickAt.getTime() > asleepAfterMs
      ? { from: lastTickAt, to: now }
      : null;
  if (running) return { asleep, due: [], waiting: [] };
  const runnable = rounds.filter((round) => isRoundDue(round, now) && allowedHere(round) && ready(round));
  const waiting = computerFree ? [] : runnable.filter((round): round is MapCheckSchedule => yieldsToBusyComputer(round, now));
  const held = new Set<ScheduleRecord>(waiting);
  const due = runnable
    .filter((round) => !held.has(round))
    .sort((a, b) => kindRank(a) - kindRank(b) || Date.parse(a.nextDueAt) - Date.parse(b.nextDueAt));
  return { asleep, due, waiting };
}

/** Whether a due schedule waits while the computer is busy: a map check, until it has been due a day. */
export function yieldsToBusyComputer(round: ScheduleRecord, now: Date): boolean {
  return round.kind === 'mapCheck' && isRoundDue(round, now) && now.getTime() - Date.parse(round.nextDueAt) < MAP_CHECK_WAITS_AT_MOST_MS;
}

/** The map check goes first, while the answer that the computer is free is fresh. */
function kindRank(round: ScheduleRecord): number {
  if (round.kind === 'mapCheck') return -1;
  if (round.kind === 'consistency') return 0;
  if (isOntologyRoundKind(round.kind)) return 1;
  return 2;
}

/** Whether a due run is on time or a catch-up: more than one tick late is a catch-up. */
export function triggerFor(round: ScheduleRecord, now: Date, tickMs = TICK_MS): 'clock' | 'catch-up' {
  const due = Date.parse(round.nextDueAt);
  return Number.isFinite(due) && now.getTime() - due > tickMs ? 'catch-up' : 'clock';
}

/** What a pass changes on its schedule: last run stamped, next boundary strictly after now. */
export function afterPass(round: ScheduleRecord, now: Date): Pick<ScheduleRecord, 'lastPassAt' | 'nextDueAt'> {
  return {
    lastPassAt: now.toISOString(),
    nextDueAt: nextDueAt(round.cadence, now).toISOString(),
  };
}

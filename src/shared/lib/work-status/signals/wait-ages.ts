import type { AgentSessionRow, AgentSessionState } from '../tauri-work-status';
import type { StateSince } from './session-lines';

/** A session's state as this screen remembers it, with the settled state it left while the new one is young. */
export interface SeenState extends StateSince {
  /** The state before this one; it still decides order while this one has held under `STATE_SETTLE_MS`. */
  before: StateSince | null;
}

/** A remembered state with what the screen could not watch of it. */
export interface WatchedState extends SeenState {
  /** A span this screen did not watch lies inside the state, so its age is a lower bound and reads "about". */
  unwatched: boolean;
}

/** One wait as the header counts it. */
export interface WaitAge {
  pid: number;
  /** Whole minutes since the wait began, as this screen saw it. */
  minutes: number;
  /** First seen already waiting, or not watched for a span inside the wait: the age reads "about". */
  about: boolean;
}

/** The ink of an age: `quiet` passed no threshold, `watch` is amber, `act` the act colour. */
export type AgeInk = 'quiet' | 'watch' | 'act';

/** A wait reads in the act colour from this many minutes. */
export const WAIT_ACT_MINUTES = 30;
/** A quiet subagent or working agent reads amber from this many minutes; it never reaches the act colour. */
export const QUIET_WATCH_MINUTES = 10;
/** A state held under this long moves nothing: order follows the state before it. */
export const STATE_SETTLE_MS = 5_000;

const MS_PER_MINUTE = 60_000;
const isWait = (state: AgentSessionState) => state === 'waitingApproval' || state === 'waitingAnswer';
const ascending = (a: number, b: number) => (a === b ? 0 : a < b ? -1 : 1);

/** A wait's ink: amber from its first second, the act colour from `WAIT_ACT_MINUTES`, "about" or not. */
export const waitInkOf = (minutes: number): AgeInk => (minutes >= WAIT_ACT_MINUTES ? 'act' : 'watch');

/** A quiet subagent's or working agent's ink: amber from `QUIET_WATCH_MINUTES`, never the act colour. */
export const quietInkOf = (minutes: number): AgeInk => (minutes >= QUIET_WATCH_MINUTES ? 'watch' : 'quiet');

const settledAt = (seen: SeenState, atMs: number) => seen.before === null || seen.sinceMs === null || atMs - seen.sinceMs >= STATE_SETTLE_MS;

/** The state that decides a session's place at `atMs`: the one before while the current has held under `STATE_SETTLE_MS`. */
export function settledStateOf(seen: SeenState, atMs: number): StateSince {
  return seen.before !== null && !settledAt(seen, atMs) ? seen.before : seen;
}

const plain = ({ state, sinceMs, sinceStart }: StateSince): StateSince => ({ state, sinceMs, sinceStart });

/**
 * Since when each listed session has said what it says now. A session first seen takes its start,
 * except a wait, which counts from the read that first saw it, never from the start; a change
 * takes the read that saw it. A change back within `STATE_SETTLE_MS` restores the state
 * before, its age untouched. A pid no longer listed is dropped. The previous map comes back when
 * nothing changed. O(rows).
 */
export function rememberSeenStates(
  previous: ReadonlyMap<number, SeenState>,
  rows: readonly AgentSessionRow[],
  readAtMs: number,
  startedAtMsOf: (pid: number) => number | null,
): ReadonlyMap<number, SeenState> {
  const next = new Map<number, SeenState>();
  let changed = rows.length !== previous.size;
  for (const row of rows) {
    const kept = previous.get(row.pid);
    if (kept && kept.state === row.state) {
      const startLearned = kept.sinceStart && kept.sinceMs === null ? startedAtMsOf(row.pid) : null;
      if (startLearned !== null) changed = true;
      next.set(row.pid, startLearned === null ? kept : { ...kept, sinceMs: startLearned });
      continue;
    }
    changed = true;
    if (!kept) {
      next.set(row.pid, { state: row.state, sinceMs: isWait(row.state) ? readAtMs : startedAtMsOf(row.pid), sinceStart: true, before: null });
      continue;
    }
    const settled = settledAt(kept, readAtMs);
    if (!settled && kept.before?.state === row.state) {
      next.set(row.pid, { ...plain(kept.before), before: null });
      continue;
    }
    next.set(row.pid, { state: row.state, sinceMs: readAtMs, sinceStart: false, before: settled ? plain(kept) : kept.before });
  }
  return changed ? next : previous;
}

/**
 * Marks each state that began at or before `watchedFromMs`, the first read after the last span this
 * screen did not watch: such a state ran through that span. `null`: nothing watched yet. O(states).
 */
export function withUnwatched(seen: ReadonlyMap<number, SeenState>, watchedFromMs: number | null): ReadonlyMap<number, WatchedState> {
  const marked = new Map<number, WatchedState>();
  for (const [pid, state] of seen) {
    marked.set(pid, { ...state, unwatched: watchedFromMs !== null && state.sinceMs !== null && state.sinceMs <= watchedFromMs });
  }
  return marked;
}

/**
 * Each waiting session's age at `nowMs`, longest first; a wait younger than `STATE_SETTLE_MS` after
 * the settled ones. O(sessions log sessions).
 */
export function waitAgesOf(watched: ReadonlyMap<number, WatchedState>, nowMs: number): WaitAge[] {
  const waits: { age: WaitAge; settled: boolean; sinceMs: number }[] = [];
  for (const [pid, state] of watched) {
    if (!isWait(state.state) || state.sinceMs === null) continue;
    waits.push({
      age: { pid, minutes: Math.max(0, Math.floor((nowMs - state.sinceMs) / MS_PER_MINUTE)), about: state.sinceStart || state.unwatched },
      settled: isWait(settledStateOf(state, nowMs).state),
      sinceMs: state.sinceMs,
    });
  }
  waits.sort((a, b) => Number(b.settled) - Number(a.settled) || a.sinceMs - b.sinceMs || a.age.pid - b.age.pid);
  return waits.map(wait => wait.age);
}

const JUMP_RANK: Partial<Record<AgentSessionState, number>> = { failed: 0, waitingApproval: 1, waitingAnswer: 1 };

/**
 * The pids ⌘J visits at `nowMs`: failed sessions not yet opened, longest failed first, then waits,
 * longest first; each by its settled state, so a change under `STATE_SETTLE_MS` keeps its place and
 * a session that just failed or began to wait comes after them. Unknown starts go last in their
 * rank. O(sessions log sessions).
 */
export function jumpOrderOf(seen: ReadonlyMap<number, SeenState>, nowMs: number, openedFailed: ReadonlySet<number>): number[] {
  const rankOf = (pid: number, state: StateSince) => (state.state === 'failed' && openedFailed.has(pid) ? undefined : JUMP_RANK[state.state]);
  const targets: { pid: number; young: boolean; rank: number; sinceMs: number }[] = [];
  for (const [pid, state] of seen) {
    const settled = settledStateOf(state, nowMs);
    const settledRank = rankOf(pid, settled);
    const young = settledRank === undefined;
    const rank = young ? rankOf(pid, state) : settledRank;
    if (rank === undefined) continue;
    targets.push({ pid, young, rank, sinceMs: (young ? state.sinceMs : settled.sinceMs) ?? Number.POSITIVE_INFINITY });
  }
  targets.sort((a, b) => Number(a.young) - Number(b.young) || a.rank - b.rank || ascending(a.sinceMs, b.sinceMs) || a.pid - b.pid);
  return targets.map(target => target.pid);
}

/** The pid ⌘J opens after `currentPid`: the first when none is open or it left the order, `null` past the last. */
export function nextJumpAfter(order: readonly number[], currentPid: number | null): number | null {
  const index = currentPid === null ? -1 : order.indexOf(currentPid);
  if (index === -1) return order[0] ?? null;
  return order[index + 1] ?? null;
}

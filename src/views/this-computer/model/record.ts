import type { LoadHistory, Usage } from '@/shared/lib/work-status/signals/load-history';
import { pidOfAgentKey } from '@/shared/lib/work-status/signals/running-board';

import type { MonitorSession } from '@/widgets/work-monitor';

import type { Unit } from './chart-choice';

/**
 * What the chart draws of the load history: values where they were read, and a named stretch
 * wherever they were not. Nothing is averaged and nothing joins two sides of a stretch.
 */

const MINUTE_MS = 60_000;
/** macOS counts memory in binary gigabytes, so a 64 GB Mac reads 64. */
const BYTES_PER_GB = 1024 ** 3;
/** Samples come every 5 s; further apart than this, one or more were not read. */
const NEXT_SAMPLE_WITHIN_MS = 12_000;

export interface TimeWindow {
  fromMs: number;
  toMs: number;
}

/** The last `minutes`, ending at the newest sample while that is fresh. */
export function windowOf({ moments }: LoadHistory, nowMs: number, minutes: 5 | 15): TimeWindow {
  const last = moments.at(-1);
  const isFresh = last !== undefined && !('missing' in last && last.missing === 'closed') && nowMs - last.atMs <= NEXT_SAMPLE_WITHIN_MS;
  const toMs = isFresh ? last.atMs : nowMs;
  return { fromMs: toMs - minutes * MINUTE_MS, toMs };
}

export interface Moment {
  atMs: number;
  /** Cores or GB of the whole computer. */
  value: number;
  /** Each session's share, in the order of the sessions given. */
  parts: readonly number[];
}

/** Time with no figure. `before`: the record had not begun. */
export interface Unread extends TimeWindow {
  why: 'before' | 'closed' | 'unread';
}

export interface LoadRecord {
  /** Joined values, oldest first; the first may hold the one moment before the window, so the line enters at its edge. */
  runs: readonly (readonly Moment[])[];
  unread: readonly Unread[];
}

const amountOf = (usage: Usage | undefined, unit: Unit): number | null =>
  usage === undefined ? null : unit === 'cpu' ? usage.cores : usage.memoryBytes / BYTES_PER_GB;

/** What a session used in one sample; `null` when it had no program then, also when its pid was another program's. */
function sessionAmount(usages: ReadonlyMap<number, Usage>, atMs: number, { agent, endedAtMs }: MonitorSession, unit: Unit): number | null {
  const pid = pidOfAgentKey(agent.key);
  if (pid === null || atMs < (agent.startedAtMs ?? 0) || atMs > (endedAtMs ?? Infinity) + NEXT_SAMPLE_WITHIN_MS) return null;
  return amountOf(usages.get(pid), unit);
}

/** The window's values split by `sessions`, and the stretches of it with none. O(moments x sessions). */
export function recordOf(history: LoadHistory, sessions: readonly MonitorSession[], unit: Unit, { fromMs, toMs }: TimeWindow): LoadRecord {
  const runs: Moment[][] = [];
  const unread: Unread[] = [];
  let run: Moment[] | null = null;
  let lastReadAtMs: number | null = null;
  let missing = false;
  let closed = false;
  const missedUntil = (untilMs: number) => {
    const stretch = { fromMs: Math.max(fromMs, lastReadAtMs ?? fromMs), toMs: untilMs };
    if (stretch.toMs <= stretch.fromMs) return;
    const begins = lastReadAtMs === null && !closed && (history.startedAtMs ?? Infinity) > fromMs;
    unread.push({ ...stretch, why: begins ? 'before' : closed ? 'closed' : 'unread' });
  };
  for (const moment of history.moments) {
    const total = 'missing' in moment ? null : amountOf(moment.mac, unit);
    if ('missing' in moment || total === null) {
      missing = true;
      closed ||= 'missing' in moment && moment.missing === 'closed';
      run = null;
      continue;
    }
    if (lastReadAtMs === null || missing || moment.atMs - lastReadAtMs > NEXT_SAMPLE_WITHIN_MS) {
      missedUntil(moment.atMs);
      run = null;
    }
    lastReadAtMs = moment.atMs;
    missing = false;
    closed = false;
    const parts = sessions.map(session => sessionAmount(moment.sessions, moment.atMs, session, unit) ?? 0);
    if (run === null) {
      run = [];
      runs.push(run);
    }
    run.push({ atMs: moment.atMs, value: total, parts });
  }
  if (lastReadAtMs === null || missing || toMs - lastReadAtMs > NEXT_SAMPLE_WITHIN_MS) missedUntil(toMs);
  const shown = runs.map(each => each.filter((moment, index) => moment.atMs >= fromMs || (each[index + 1]?.atMs ?? -Infinity) >= fromMs));
  return { runs: shown.filter(each => each.length > 0), unread };
}

/** Every value inside the window, oldest first: what the crosshair, the high and the scale look at. */
export const momentsIn = ({ runs }: LoadRecord, { fromMs }: TimeWindow): Moment[] => runs.flat().filter(moment => moment.atMs >= fromMs);

/** The moment read nearest to `atMs`; `null` where nothing was read. */
export function momentAt(moments: readonly Moment[], atMs: number | null): Moment | null {
  if (atMs === null) return null;
  const near = moments.reduce<Moment | null>((best, moment) => (best === null || Math.abs(moment.atMs - atMs) < Math.abs(best.atMs - atMs) ? moment : best), null);
  return near !== null && Math.abs(near.atMs - atMs) <= NEXT_SAMPLE_WITHIN_MS / 2 ? near : null;
}

export type MomentMove = 'back' | 'on' | 'minuteBack' | 'minuteOn' | 'first' | 'last';

/** Where a key takes the crosshair from `atMs`; from nowhere it begins at the newest moment. */
export function movedTo(moments: readonly Moment[], atMs: number | null, move: MomentMove): number | null {
  const at = moments.findIndex(moment => moment.atMs === atMs);
  const last = moments.length - 1;
  if (move === 'first') return moments[0]?.atMs ?? null;
  if (move === 'last' || at === -1) return moments[last]?.atMs ?? null;
  const here = moments[at]!.atMs;
  if (move === 'back') return moments[Math.max(0, at - 1)]!.atMs;
  if (move === 'on') return moments[Math.min(last, at + 1)]!.atMs;
  if (move === 'minuteBack') return (moments.findLast(moment => moment.atMs <= here - MINUTE_MS) ?? moments[0]!).atMs;
  return (moments.find(moment => moment.atMs >= here + MINUTE_MS) ?? moments[last]!).atMs;
}

/** Below this a value reads 0.0. */
export const NAMED_FROM = 0.05;
/** Of fewer moments none is a high yet. */
const MOMENTS_FOR_HIGH = 6;
/** A session that held less than this is not who made the high. */
const HOLDS_FROM: Record<Unit, number> = { cpu: 0.3, memory: 0.1 };
/** Under this a session has no line of its own in the chart. */
export const DRAWN_FROM = HOLDS_FROM;

export interface High {
  moment: Moment;
  /** The session that held most then. */
  holder: MonitorSession | null;
}

/** The window's highest value, the newest of equal ones; `null` of too few moments. */
export function highOf(moments: readonly Moment[], sessions: readonly MonitorSession[], unit: Unit): High | null {
  const moment = moments.reduce<Moment | null>((best, each) => (best === null || each.value >= best.value ? each : best), null);
  if (moment === null || moments.length < MOMENTS_FOR_HIGH || moment.value < NAMED_FROM) return null;
  const most = moment.parts.reduce((best, part, index) => (part > (moment.parts[best] ?? 0) ? index : best), 0);
  return { moment, holder: (moment.parts[most] ?? 0) > HOLDS_FROM[unit] ? (sessions[most] ?? null) : null };
}

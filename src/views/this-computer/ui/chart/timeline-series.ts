import type { LoadHistory, Usage } from '@/shared/lib/work-status/signals/load-history';
import { pidOfAgentKey } from '@/shared/lib/work-status/signals/running-board';

import type { MonitorSession } from '@/widgets/work-monitor';

import type { ChartChoice, Unit } from '../../model/chart-choice';

/**
 * What the chart draws of the load history: values where they were read, and a named stretch
 * wherever they were not. Nothing is averaged and nothing joins two sides of a stretch.
 */

const MINUTE_MS = 60_000;
/** macOS counts memory in binary gigabytes, so a 64 GB Mac reads 64. */
const BYTES_PER_GB = 1024 ** 3;
/** A record shorter than this keeps to the right of the chart, so that its first points do not stretch across all of it. */
const SHOWN_AT_LEAST_MS = MINUTE_MS;
/** Samples come every 5 s; further apart than this, one or more were not read. */
const NEXT_SAMPLE_WITHIN_MS = 12_000;

export interface TimeWindow {
  fromMs: number;
  toMs: number;
}

export interface ShownWindow extends TimeWindow {
  /** The span chosen, or the one the record is growing into. */
  minutes: 5 | 15;
  /** The record does not fill the span yet, so the axis begins at the first reading. */
  growing: boolean;
}

/** When the first figure of a record came, while its beginning is still kept. */
function firstReadAtMs({ moments, startedAtMs }: LoadHistory): number | null {
  if (startedAtMs === null || moments[0]?.atMs !== startedAtMs) return null;
  return moments.find(moment => !('missing' in moment) && moment.mac.cores !== null)?.atMs ?? startedAtMs;
}

/**
 * What is shown: the span the person chose, whole; else everything recorded, up to fifteen minutes.
 * It ends at the newest sample while that is fresh.
 */
export function windowOf(history: LoadHistory, nowMs: number, span: ChartChoice['span']): ShownWindow {
  const last = history.moments.at(-1);
  const fresh = last !== undefined && !('missing' in last && last.missing === 'closed') && nowMs - last.atMs <= NEXT_SAMPLE_WITHIN_MS;
  const toMs = fresh ? last.atMs : nowMs;
  const firstMs = firstReadAtMs(history);
  const recordedMs = firstMs === null ? (history.startedAtMs === null ? 0 : Infinity) : toMs - firstMs;
  const minutes = span ?? (recordedMs >= 5 * MINUTE_MS ? 15 : 5);
  const growing = span === null && firstMs !== null && recordedMs < minutes * MINUTE_MS;
  return { fromMs: toMs - (growing ? Math.max(SHOWN_AT_LEAST_MS, recordedMs) : minutes * MINUTE_MS), toMs, minutes, growing };
}

export interface Moment {
  atMs: number;
  /** Cores or GB: the computer's, or the one session's when one is charted. */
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

/**
 * The window's values, for this computer split by `sessions` or for `only` one session. A session
 * that did not run has no line and no hatch then: the computer was read. O(moments x sessions).
 */
export function recordOf(history: LoadHistory, sessions: readonly MonitorSession[], only: MonitorSession | null, unit: Unit, { fromMs, toMs }: TimeWindow): LoadRecord {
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
    const parts = (only ? [only] : sessions).map(session => sessionAmount(moment.sessions, moment.atMs, session, unit));
    const value = only ? parts[0]! : total;
    if (value === null) {
      run = null;
      continue;
    }
    if (run === null) {
      run = [];
      runs.push(run);
    }
    run.push({ atMs: moment.atMs, value, parts: parts.map(part => part ?? 0) });
  }
  if (lastReadAtMs === null || missing || toMs - lastReadAtMs > NEXT_SAMPLE_WITHIN_MS) missedUntil(toMs);
  const shown = runs.map(each => each.filter((moment, index) => moment.atMs >= fromMs || (each[index + 1]?.atMs ?? -Infinity) >= fromMs));
  return { runs: shown.filter(each => each.length > 0), unread };
}

/** Every value inside the window, oldest first: what the crosshair, the peaks and the scale look at. */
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

export interface Scale {
  top: number;
  ticks: readonly number[];
}

/** The first step at or above the high with 2 % of air, up to all of the computer; never under 2 cores for it or 0.5 for a session. */
export function scaleOf(high: number, capacity: number, unit: Unit, single: boolean): Scale {
  const steps = (unit === 'cpu' ? [0.5, 1, 2, 4, 8] : [1, 2, 4, 8, 16, 32, 64, 128, 256]).filter(step => step < capacity);
  const lowest = unit === 'cpu' && !single ? 2 : 0;
  const top = steps.find(step => step >= lowest && step >= high * 1.02) ?? capacity;
  const thirds = unit === 'cpu' && top === capacity && top % 3 === 0;
  return { top, ticks: thirds ? [top / 3, (top / 3) * 2, top] : [top / 2, top] };
}

/** Below this a value reads 0.0. */
export const NAMED_FROM = 0.05;

export interface Peak {
  moment: Moment;
  /** The window's highest value. */
  high: boolean;
}

/** The climbs worth a name, highest first: the high always, others over 30 % of it that stand highest within 9 % of the span. */
export function peaksOf(moments: readonly Moment[], { fromMs, toMs }: TimeWindow, single: boolean): Peak[] {
  const high = moments.reduce<Moment | null>((best, moment) => (best === null || moment.value > best.value ? moment : best), null);
  if (high === null || high.value < NAMED_FROM) return [];
  const floor = Math.max(high.value * 0.3, single ? 0.3 : 2.5);
  const reachMs = (toMs - fromMs) * 0.09;
  const others = moments.filter(moment => {
    if (moment === high || moment.value < floor) return false;
    return !moments.some(other => Math.abs(other.atMs - moment.atMs) < reachMs && (other.value > moment.value || (other.value === moment.value && other.atMs < moment.atMs)));
  });
  return [{ moment: high, high: true }, ...others.sort((a, b) => b.value - a.value).map(moment => ({ moment, high: false }))].slice(0, single ? 3 : 4);
}

export interface Holder {
  session: MonitorSession;
  value: number;
}

/** Every session that held a quarter or more of `moment`, the largest first; none when none did. */
export const holdersOf = (moment: Moment, sessions: readonly MonitorSession[]): Holder[] =>
  sessions
    .map((session, index) => ({ session, value: moment.parts[index] ?? 0 }))
    .filter(({ value }) => value > 0 && value >= moment.value / 4)
    .sort((a, b) => b.value - a.value);

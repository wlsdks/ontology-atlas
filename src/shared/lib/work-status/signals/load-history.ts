import type { LoadRead } from '../tauri-work-status';
import { RUN_CLOCK_SPAN_S } from './step-age';

/**
 * What this computer and each session used over the last fifteen minutes, in page memory only. A
 * failed sample and the time the page was closed are kept as what they are, so nothing is ever
 * drawn across them.
 */

const SPAN_MS = RUN_CLOCK_SPAN_S * 1000;

export interface Usage {
  /** `null` in the first sample after a start: a CPU figure needs the one before it. */
  cores: number | null;
  memoryBytes: number;
}

/** `failed`: a sample that could not be read. `closed`: the page was hidden or left from here on. */
export type LoadMoment = { atMs: number; mac: Usage; sessions: ReadonlyMap<number, Usage> } | { atMs: number; missing: 'failed' | 'closed' };

export interface LoadHistory {
  /** The first sample since the record began; `null` before any. */
  readonly startedAtMs: number | null;
  /** Oldest first: the last fifteen minutes, and the one before them, which says how they begin. */
  readonly moments: readonly LoadMoment[];
  /** From the newest sample that read the Mac; `null` before any. */
  readonly computer: { coreCount: number; memoryBytes: number } | null;
}

export const EMPTY_LOAD_HISTORY: LoadHistory = { startedAtMs: null, moments: [], computer: null };

function keep(history: LoadHistory, moment: LoadMoment, computer = history.computer): LoadHistory {
  const from = moment.atMs - SPAN_MS;
  const before = history.moments.filter(kept => kept.atMs <= moment.atMs);
  const firstInside = before.findIndex(kept => kept.atMs >= from);
  const kept = firstInside === -1 ? before.slice(-1) : before.slice(Math.max(0, firstInside - 1));
  return { startedAtMs: history.startedAtMs ?? moment.atMs, moments: [...kept, moment], computer };
}

/** The history with one sample taken at `atMs`, its sessions by pid. O(moments + sessions). */
export function withLoadSample(history: LoadHistory, read: LoadRead, atMs: number): LoadHistory {
  const { mac, sessions } = read;
  if (read.status === 'failed' || mac === null) return keep(history, { atMs, missing: 'failed' });
  const usage = ({ cpuCores, memoryBytes }: { cpuCores: number | null; memoryBytes: number }): Usage => ({ cores: cpuCores, memoryBytes });
  const byPid = new Map(Object.entries(sessions).map(([pid, load]) => [Number(pid), usage(load)]));
  return keep(
    history,
    { atMs, mac: usage({ cpuCores: mac.cpuCores, memoryBytes: mac.memoryUsedBytes }), sessions: byPid },
    { coreCount: mac.coreCount, memoryBytes: mac.memoryTotalBytes },
  );
}

/** The history with nothing read from `atMs` on, since the page was hidden or left. */
export function closedAt(history: LoadHistory, atMs: number): LoadHistory {
  const last = history.moments.at(-1);
  return last === undefined || ('missing' in last && last.missing === 'closed') ? history : keep(history, { atMs, missing: 'closed' });
}

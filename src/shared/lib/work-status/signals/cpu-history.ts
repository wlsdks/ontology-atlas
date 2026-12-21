import type { LoadRead } from '../tauri-work-status';
import { RUN_CLOCK_SPAN_S } from './clock-lanes';

/**
 * This computer's CPU over Running's clock, in page memory only: gone on reload, and starting where
 * Running's record starts. A hidden stretch is a gap, never a guess.
 */

const SPAN_MS = RUN_CLOCK_SPAN_S * 1000;

/** One sample: cores busy, or `null` where nothing was read (a failed sample, or a gap). */
export interface CpuSample {
  atMs: number;
  cores: number | null;
}

export interface CpuHistory {
  /** The first sample since the record began; `null` before any. */
  readonly startedAtMs: number | null;
  /** Oldest first, none older than the clock's span before the newest. */
  readonly samples: readonly CpuSample[];
  /** All cores, from the newest sample that read the Mac: the scale's top. */
  readonly coreCount: number | null;
}

export const EMPTY_CPU_HISTORY: CpuHistory = { startedAtMs: null, samples: [], coreCount: null };

function keep(history: CpuHistory, sample: CpuSample, coreCount: number | null): CpuHistory {
  const from = sample.atMs - SPAN_MS;
  const samples = [...history.samples.filter(kept => kept.atMs >= from && kept.atMs < sample.atMs), sample];
  return { startedAtMs: history.startedAtMs ?? sample.atMs, samples, coreCount: coreCount ?? history.coreCount };
}

/**
 * The history with one load sample added at `atMs`. A failed sample, or one that carries no CPU
 * figure yet, is kept as a gap. O(samples).
 */
export function withCpuSample(history: CpuHistory, read: LoadRead | null, atMs: number): CpuHistory {
  const mac = read?.status === 'read' ? read.mac : null;
  return keep(history, { atMs, cores: mac?.cpuCores ?? null }, mac?.coreCount ?? null);
}

/** The history with a gap at `atMs`: the page was hidden, so nothing was read. */
export function withCpuGap(history: CpuHistory, atMs: number): CpuHistory {
  return history.startedAtMs === null ? history : keep(history, { atMs, cores: null }, null);
}

/**
 * The samples inside the clock at `nowMs`, each the mean of itself and its read neighbours (a
 * 3-sample moving average). A gap stays a gap and is never averaged across. O(samples).
 */
export function smoothedCpu(history: CpuHistory, nowMs: number): CpuSample[] {
  const { samples } = history;
  const from = nowMs - SPAN_MS;
  const smoothed: CpuSample[] = [];
  samples.forEach((sample, index) => {
    if (sample.atMs < from || sample.atMs > nowMs) return;
    if (sample.cores === null) {
      smoothed.push(sample);
      return;
    }
    const near = [samples[index - 1], sample, samples[index + 1]]
      .map(neighbour => neighbour?.cores)
      .filter((cores): cores is number => typeof cores === 'number');
    smoothed.push({ atMs: sample.atMs, cores: near.reduce((sum, cores) => sum + cores, 0) / near.length });
  });
  return smoothed;
}

/**
 * How long the record covers at `nowMs`, for "{age} recorded"; `null` before any sample or once it
 * fills the clock, when the label hides.
 */
export function recordedMsOf(history: CpuHistory, nowMs: number): number | null {
  if (history.startedAtMs === null) return null;
  const recorded = Math.max(0, nowMs - history.startedAtMs);
  return recorded >= SPAN_MS ? null : recorded;
}

import type { LoadRead, MemoryPressure } from '../tauri-work-status';

/** The hour the page keeps: 720 samples a series, and none older than an hour before the newest. */
const SAMPLES_A_SERIES = 720;
/** The hour a series keeps and a trace draws. */
export const HOUR_MS = 60 * 60 * 1000;
/** macOS counts memory in binary gigabytes, so a 64 GB Mac reads 64. */
const BYTES_PER_GB = 1024 ** 3;
const PRESSURE_LEVEL: Readonly<Record<MemoryPressure, number>> = { normal: 0, warning: 1, critical: 2 };

/** Row 0's key; every other row is the session pid its samples arrive under. */
export const COMPUTER_ROW = 'computer';

/** What a row keeps over the hour: cores in use and memory in GB; row 0 also the load average and pressure. */
type HourSeries = 'cores' | 'memoryGb' | 'load1' | 'pressure';

/**
 * One series of the hour as a trace reads it: the sample times and the figures, in rings where the
 * `count` samples run from index `first`, oldest first. `NaN` is a sample that read nothing. A new
 * object only when a sample arrives, so a trace keyed on it computes its path once a sample.
 */
export interface LoadHour {
  readonly times: Float64Array;
  readonly values: Float32Array;
  readonly first: number;
  readonly count: number;
  /** What the series is drawn against, from the newest sample that read it. */
  readonly capacity: number | null;
}

interface Series {
  values: Float32Array;
  capacity: number | null;
  /** The newest sample that carried this row; an hour after it, the series is dropped. */
  lastSeenMs: number;
  snapshot: LoadHour | null;
  snapshotVersion: number;
}

interface Hour {
  root: string;
  times: Float64Array;
  first: number;
  count: number;
  /** One more for each sample. */
  version: number;
  series: Map<string, Series>;
}

/** The one repository's hour, in this page's memory only: gone on reload and replaced on a repository change. */
let hour: Hour | null = null;

const seriesKey = (row: string, name: HourSeries) => `${row}/${name}`;
const figure = (value: number | null | undefined) => (value === null || value === undefined ? Number.NaN : value);

function emptyHour(root: string): Hour {
  return { root, times: new Float64Array(SAMPLES_A_SERIES), first: 0, count: 0, version: 0, series: new Map() };
}

/** Writes one figure of the newest sample into its series, starting the series when it is new. */
function writeFigure(current: Hour, slot: number, key: string, value: number, capacity: number | null, atMs: number): void {
  let series = current.series.get(key);
  if (!series) {
    series = { values: new Float32Array(SAMPLES_A_SERIES).fill(Number.NaN), capacity, lastSeenMs: atMs, snapshot: null, snapshotVersion: -1 };
    current.series.set(key, series);
  }
  series.values[slot] = value;
  series.lastSeenMs = atMs;
  if (capacity !== null) series.capacity = capacity;
}

/**
 * Keeps one load sample, as each answer of the existing 5-second read arrives: the computer's cores
 * in use, memory, 1-minute load average and pressure, and each sent session's cores and memory. A
 * failed sample or a missing figure is kept as `NaN`, never a zero. A sample for another repository
 * drops the hour first; a row absent for an hour is dropped. No timer: only an answer moves it.
 * O(series) a sample.
 */
export function recordLoadSample(root: string, read: LoadRead, atMs: number): void {
  if (!hour || hour.root !== root) hour = emptyHour(root);
  const current = hour;
  const size = SAMPLES_A_SERIES;
  if (current.count > 0 && atMs <= current.times[(current.first + current.count - 1) % size]) return;
  while (current.count > 0 && (current.count === size || current.times[current.first] < atMs - HOUR_MS)) {
    current.first = (current.first + 1) % size;
    current.count -= 1;
  }
  const slot = (current.first + current.count) % size;
  current.times[slot] = atMs;
  current.count += 1;
  current.version += 1;
  for (const series of current.series.values()) series.values[slot] = Number.NaN;

  const mac = read.status === 'read' ? read.mac : null;
  if (mac) {
    const memoryTotalGb = mac.memoryTotalBytes / BYTES_PER_GB;
    writeFigure(current, slot, seriesKey(COMPUTER_ROW, 'cores'), figure(mac.cpuCores), mac.coreCount, atMs);
    writeFigure(current, slot, seriesKey(COMPUTER_ROW, 'memoryGb'), mac.memoryUsedBytes / BYTES_PER_GB, memoryTotalGb, atMs);
    writeFigure(current, slot, seriesKey(COMPUTER_ROW, 'load1'), figure(mac.loadAverage1), mac.coreCount, atMs);
    writeFigure(current, slot, seriesKey(COMPUTER_ROW, 'pressure'), PRESSURE_LEVEL[mac.pressure], PRESSURE_LEVEL.critical, atMs);
  }
  if (read.status === 'read') {
    for (const [pid, session] of Object.entries(read.sessions)) {
      writeFigure(current, slot, seriesKey(pid, 'cores'), figure(session.cpuCores), mac?.coreCount ?? null, atMs);
      writeFigure(current, slot, seriesKey(pid, 'memoryGb'), session.memoryBytes / BYTES_PER_GB, mac ? mac.memoryTotalBytes / BYTES_PER_GB : null, atMs);
    }
  }
  for (const [key, series] of current.series) if (series.lastSeenMs < atMs - HOUR_MS) current.series.delete(key);
}

/** One row's series of the hour, or `null` when the row has none kept. */
export function loadHour(row: string, name: HourSeries): LoadHour | null {
  const series = hour?.series.get(seriesKey(row, name));
  if (!hour || !series) return null;
  if (series.snapshotVersion !== hour.version || !series.snapshot) {
    series.snapshot = { times: hour.times, values: series.values, first: hour.first, count: hour.count, capacity: series.capacity };
    series.snapshotVersion = hour.version;
  }
  return series.snapshot;
}

import v8 from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LoadRead, MacLoad, SessionLoad } from '../tauri-work-status';
import { loadHour, recordLoadSample } from './load-history';

const GB = 1024 ** 3;
const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** The hour the page keeps, as the spec counts it: 720 samples a series. */
const SAMPLES_A_SERIES = 720;
/** The memory budget of 65 full rows (row 0 and 64 sessions). */
const BUDGET_BYTES = 600 * 1024;

const mac = (cpuCores: number | null, patch: Partial<MacLoad> = {}): MacLoad => ({
  memoryUsedBytes: 40 * GB, memoryTotalBytes: 64 * GB, pressure: 'normal', cpuCores, coreCount: 12, gpuPercent: null, loadAverage1: 4, loadAverage5: 3, ...patch,
});
const session = (cpuCores: number, memoryGb = 1): SessionLoad => ({ memoryBytes: memoryGb * GB, cpuCores, groups: [] });
const read = (cpuCores: number | null, sessions: LoadRead['sessions'] = {}): LoadRead => ({ status: 'read', worktrees: {}, outside: [], sessions, mac: mac(cpuCores) });
const FAILED: LoadRead = { status: 'failed', worktrees: {}, outside: [], sessions: {}, mac: null };

/** Each test keeps its own repository, so a root change drops the last test's hour. */
let rootCount = 0;
const freshRoot = () => `/repo/${(rootCount += 1)}`;

/** The series as plain arrays, oldest first. */
function series(row: string, name: Parameters<typeof loadHour>[1]) {
  const hour = loadHour(row, name);
  if (!hour) return null;
  const size = hour.times.length;
  const times: number[] = [];
  const values: number[] = [];
  for (let index = 0; index < hour.count; index += 1) {
    times.push(hour.times[(hour.first + index) % size]);
    values.push(hour.values[(hour.first + index) % size]);
  }
  return { times, values };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the hour of load samples', () => {
  it('keeps 720 samples a series, so sample 721 drops the first', () => {
    const root = freshRoot();
    for (let index = 0; index <= SAMPLES_A_SERIES; index += 1) recordLoadSample(root, read(index / 100), index * SECOND);
    const cores = series('computer', 'cores');
    expect(cores?.times).toHaveLength(SAMPLES_A_SERIES);
    expect(cores?.times[0]).toBe(SECOND);
    expect(cores?.values[0]).toBeCloseTo(0.01);
    expect(cores?.times.at(-1)).toBe(SAMPLES_A_SERIES * SECOND);
  });

  it('keeps only the last hour, counted back from the newest sample', () => {
    const root = freshRoot();
    recordLoadSample(root, read(1), 0);
    recordLoadSample(root, read(2), 30 * MINUTE);
    recordLoadSample(root, read(3), 61 * MINUTE);
    expect(series('computer', 'cores')?.times).toEqual([30 * MINUTE, 61 * MINUTE]);
  });

  it('keeps a failed sample as a hole in every series, never a zero', () => {
    const root = freshRoot();
    recordLoadSample(root, read(4, { 101: session(1.5, 2) }), 0);
    recordLoadSample(root, FAILED, 5 * SECOND);
    recordLoadSample(root, read(null), 10 * SECOND);
    recordLoadSample(root, read(5, { 101: session(1, 2) }), 15 * SECOND);
    const cores = series('computer', 'cores');
    expect(cores?.times).toEqual([0, 5 * SECOND, 10 * SECOND, 15 * SECOND]);
    expect(cores?.values[0]).toBe(4);
    expect(Number.isNaN(cores?.values[1])).toBe(true);
    // A sample with no CPU figure (the first after load was off) is a hole too.
    expect(Number.isNaN(cores?.values[2])).toBe(true);
    expect(cores?.values[3]).toBe(5);
    const memory = series('computer', 'memoryGb');
    expect(memory?.values[0]).toBe(40);
    expect(Number.isNaN(memory?.values[1])).toBe(true);
    const sessionCores = series('101', 'cores');
    expect(Number.isNaN(sessionCores?.values[1])).toBe(true);
    expect(sessionCores?.values.includes(0)).toBe(false);
  });

  it('keeps the hour when Workshop is left and returned to, and drops it with a repository change', () => {
    const root = freshRoot();
    recordLoadSample(root, read(3), 0);
    recordLoadSample(root, read(4), 5 * SECOND);
    // Away for 8 minutes: nothing records, and nothing in the store runs meanwhile.
    recordLoadSample(root, read(6), 8 * MINUTE + 5 * SECOND);
    expect(series('computer', 'cores')?.values).toEqual([3, 4, 6]);
    recordLoadSample(freshRoot(), read(7), 8 * MINUTE + 10 * SECOND);
    expect(series('computer', 'cores')?.values).toEqual([7]);
  });

  it('keeps a session row an hour after it left the list, then drops it', () => {
    const root = freshRoot();
    recordLoadSample(root, read(2, { 202: session(0.5) }), 0);
    recordLoadSample(root, read(2), 30 * MINUTE);
    expect(series('202', 'cores')?.values[0]).toBe(0.5);
    recordLoadSample(root, read(2), 60 * MINUTE + SECOND);
    expect(loadHour('202', 'cores')).toBeNull();
  });

  it('gives a new snapshot only when a sample arrives, so a trace recomputes once a sample', () => {
    const root = freshRoot();
    recordLoadSample(root, read(2), 0);
    const first = loadHour('computer', 'cores');
    expect(loadHour('computer', 'cores')).toBe(first);
    recordLoadSample(root, read(3), 5 * SECOND);
    const second = loadHour('computer', 'cores');
    expect(second).not.toBe(first);
    expect(loadHour('computer', 'cores')).toBe(second);
  });

  it('owns no timer: recording and reading start none', () => {
    const timeout = vi.spyOn(globalThis, 'setTimeout');
    const interval = vi.spyOn(globalThis, 'setInterval');
    const frame = vi.spyOn(globalThis, 'requestAnimationFrame');
    const root = freshRoot();
    for (let index = 0; index < 50; index += 1) {
      recordLoadSample(root, read(index % 12, { 301: session(1) }), index * 5 * SECOND);
      loadHour('computer', 'cores');
      loadHour('301', 'memoryGb');
    }
    expect(timeout).not.toHaveBeenCalled();
    expect(interval).not.toHaveBeenCalled();
    expect(frame).not.toHaveBeenCalled();
  });

  it('holds 65 full rows of an hour under 600 KiB', async () => {
    // A fresh copy of the store, measured with collection forced on both sides, counts only its hour.
    vi.resetModules();
    const fresh = await import('./load-history');
    v8.setFlagsFromString('--expose-gc');
    const collect = runInNewContext('gc') as () => void;
    collect();
    const before = process.memoryUsage();
    const root = freshRoot();
    const sessions = Object.fromEntries(Array.from({ length: 64 }, (_, index) => [String(1000 + index), session(index / 10, index)]));
    for (let index = 1; index <= SAMPLES_A_SERIES; index += 1) fresh.recordLoadSample(root, read(index % 12, sessions), index * 5 * SECOND - 1);
    collect();
    const after = process.memoryUsage();
    const held = after.arrayBuffers - before.arrayBuffers + Math.max(0, after.heapUsed - before.heapUsed);
    console.info(`65 full rows hold ${Math.round(held / 1024)} KiB (buffers ${Math.round((after.arrayBuffers - before.arrayBuffers) / 1024)} KiB)`);
    expect(fresh.loadHour('1063', 'memoryGb')?.count).toBe(SAMPLES_A_SERIES);
    expect(fresh.loadHour('computer', 'cores')?.count).toBe(SAMPLES_A_SERIES);
    expect(held).toBeGreaterThan(0);
    expect(held).toBeLessThan(BUDGET_BYTES);
  });
});

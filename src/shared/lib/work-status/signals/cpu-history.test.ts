import { describe, expect, it } from 'vitest';
import type { LoadRead } from '../tauri-work-status';
import { EMPTY_CPU_HISTORY, recordedMsOf, smoothedCpu, withCpuGap, withCpuSample } from './cpu-history';

const T0 = 1_795_300_000_000;
const S = 1000;
const MIN = 60 * S;

const read = (cpuCores: number | null): LoadRead => ({
  status: 'read',
  worktrees: {},
  outside: [],
  sessions: {},
  mac: { memoryUsedBytes: 1, memoryTotalBytes: 2, pressure: 'normal', cpuCores, coreCount: 18, gpuPercent: null },
});

describe('cpu history', () => {
  it('keeps 15 minutes of samples and the record start', () => {
    let history = EMPTY_CPU_HISTORY;
    for (let at = T0; at <= T0 + 20 * MIN; at += 5 * S) history = withCpuSample(history, read(2), at);
    expect(history.startedAtMs).toBe(T0);
    expect(history.samples[0].atMs).toBe(T0 + 5 * MIN);
    expect(history.samples.at(-1)?.atMs).toBe(T0 + 20 * MIN);
    expect(history.coreCount).toBe(18);
    expect(recordedMsOf(history, T0 + 20 * MIN)).toBeNull();
    expect(recordedMsOf(withCpuSample(EMPTY_CPU_HISTORY, read(1), T0), T0 + 4 * MIN)).toBe(4 * MIN);
  });

  it('smooths each sample over itself and its two neighbours', () => {
    let history = EMPTY_CPU_HISTORY;
    [3, 6, 0, 9].forEach((cores, index) => {
      history = withCpuSample(history, read(cores), T0 + index * 5 * S);
    });
    expect(smoothedCpu(history, T0 + 15 * S).map(sample => sample.cores)).toEqual([4.5, 3, 5, 4.5]);
  });

  it('keeps a failed sample and a hidden stretch as gaps, never averaged across', () => {
    let history = withCpuSample(EMPTY_CPU_HISTORY, read(4), T0);
    history = withCpuSample(history, { ...read(null), status: 'failed' }, T0 + 5 * S);
    history = withCpuGap(history, T0 + 10 * S);
    history = withCpuSample(history, read(8), T0 + 70 * S);
    expect(smoothedCpu(history, T0 + 70 * S).map(sample => sample.cores)).toEqual([4, null, null, 8]);
    expect(withCpuGap(EMPTY_CPU_HISTORY, T0)).toBe(EMPTY_CPU_HISTORY);
  });
});

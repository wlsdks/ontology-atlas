import { describe, expect, it } from 'vitest';

import type { LoadRead } from '../tauri-work-status';
import { closedAt, EMPTY_LOAD_HISTORY, withLoadSample } from './load-history';

const T0 = 1_795_300_000_000;
const S = 1000;
const MIN = 60 * S;

const read = (cpuCores: number | null, sessions: LoadRead['sessions'] = {}): LoadRead => ({
  status: 'read',
  sessions,
  mac: { memoryUsedBytes: 32, memoryTotalBytes: 64, pressure: 'normal', cpuCores, coreCount: 18, gpuPercent: null, loadAverage1: null },
  ports: null,
  outsidePrograms: null, weights: [],
});
const failed: LoadRead = { ...read(null), status: 'failed', mac: null };

describe('load history', () => {
  it('keeps each session by pid beside the whole computer', () => {
    const history = withLoadSample(EMPTY_LOAD_HISTORY, read(4, { 301: { cpuCores: 2.5, memoryBytes: 7, commands: [], groups: [] } }), T0);
    expect(history).toEqual({
      startedAtMs: T0,
      moments: [{ atMs: T0, mac: { cores: 4, memoryBytes: 32 }, sessions: new Map([[301, { cores: 2.5, memoryBytes: 7 }]]) }],
      computer: { coreCount: 18, memoryBytes: 64 },
    });
  });

  it('keeps fifteen minutes and the one moment before them, and never moves its start', () => {
    let history = EMPTY_LOAD_HISTORY;
    for (let at = T0; at <= T0 + 20 * MIN; at += 5 * S) history = withLoadSample(history, read(2), at);
    expect(history.startedAtMs).toBe(T0);
    expect(history.moments[0]!.atMs).toBe(T0 + 5 * MIN - 5 * S);
    expect(history.moments.at(-1)!.atMs).toBe(T0 + 20 * MIN);
  });

  it('keeps a failed sample and one closing, with the computer it knew', () => {
    let history = closedAt(EMPTY_LOAD_HISTORY, T0);
    expect(history).toBe(EMPTY_LOAD_HISTORY);
    history = withLoadSample(withLoadSample(history, read(4), T0), failed, T0 + 5 * S);
    history = closedAt(history, T0 + 7 * S);
    expect(closedAt(history, T0 + 9 * S)).toBe(history);
    // Long after, the closing is still what the last fifteen minutes begin with.
    history = withLoadSample(history, read(3), T0 + 40 * MIN);
    expect(history.moments).toMatchObject([{ missing: 'closed', atMs: T0 + 7 * S }, { mac: { cores: 3 } }]);
    expect(history).toMatchObject({ startedAtMs: T0, computer: { coreCount: 18 } });
  });
});

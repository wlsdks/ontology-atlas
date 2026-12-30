import { describe, expect, it } from 'vitest';

import type { LoadRead, MacLoad, PortRow } from '@/shared/lib/work-status/tauri-work-status';

import { FIXTURE_NOW_MS } from '../../model/monitor.fixture';
import { heldSamples, NO_SAMPLES } from './held-samples';

const GB = 1024 ** 3;
const MAC: MacLoad = { memoryUsedBytes: 31.4 * GB, memoryTotalBytes: 64 * GB, pressure: 'normal', cpuCores: 9, coreCount: 18, gpuPercent: null, loadAverage1: null };
const port = (number: number, pid: number): PortRow => ({ ports: [number], holder: { kind: 'session', pid }, isServer: true, isAirplay: false, tool: 'node', name: null, app: null, script: null, folder: [], worktreeId: null, startedAt: null, memoryBytes: null, stopPid: null });
const sampleOf = (mac: Partial<MacLoad>, over: Partial<LoadRead> = {}): LoadRead =>
  ({ status: 'read', sessions: {}, mac: { ...MAC, ...mac }, ports: [], outsidePrograms: null, weights: [], ...over });

describe('heldSamples', () => {
  it('holds an older sample for its cores without its ports and outside names', () => {
    const named = sampleOf({}, { ports: [port(3000, 301)], outsidePrograms: { programs: [], more: null, system: null } as unknown as LoadRead['outsidePrograms'] });
    const { latest, withCores } = heldSamples(heldSamples(NO_SAMPLES, named, FIXTURE_NOW_MS), sampleOf({ cpuCores: null }), FIXTURE_NOW_MS);
    expect(latest!.sample.ports).toEqual([]);
    expect(withCores!.sample).toMatchObject({ mac: { cpuCores: 9 }, ports: null, outsidePrograms: null, weights: [] });
  });

  it('keeps the age of a sample whose ports were taken away while the page was hidden', () => {
    const before = sampleOf({}, { ports: [port(3000, 301)] });
    const held = heldSamples(NO_SAMPLES, before, FIXTURE_NOW_MS - 60_000);
    const stripped = heldSamples(held, { ...before, ports: null }, FIXTURE_NOW_MS);
    expect([stripped.latest!.atMs, stripped.withCores!.atMs]).toEqual([FIXTURE_NOW_MS - 60_000, FIXTURE_NOW_MS - 60_000]);
  });

  it('forgets the figures once a sample fails or load is off', () => {
    const held = heldSamples(NO_SAMPLES, sampleOf({}), FIXTURE_NOW_MS);
    expect(heldSamples(held, null, FIXTURE_NOW_MS)).toBe(NO_SAMPLES);
    expect(heldSamples(held, held.latest!.sample, FIXTURE_NOW_MS + 5000)).toBe(held);
  });
});

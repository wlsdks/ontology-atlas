import { describe, expect, it } from 'vitest';

import { FIRST_JUDGEMENT } from '@/shared/lib/work-status/signals/computer-verdict';
import type { LoadRead, MacLoad, PortRow } from '@/shared/lib/work-status/tauri-work-status';

import { FIXTURE_NOW_MS, monitorOf, sessionOf } from '../../model/monitor.fixture';
import { LOAD_PENDING, type WorktreeLoadState } from '../../model/use-worktree-load';
import { heldSamples, NO_SAMPLES, vitalsOf, type HeldSamples } from './computer-vitals';

const GB = 1024 ** 3;
const MAC: MacLoad = { memoryUsedBytes: 31.4 * GB, memoryTotalBytes: 64 * GB, pressure: 'normal', cpuCores: 9, coreCount: 18, gpuPercent: null, loadAverage1: null };
const own = (cpuCores: number, gb: number) => ({ cpuCores, memoryBytes: gb * GB, groups: [] });
const port = (number: number, pid: number | null): PortRow => ({ ports: [number], holder: pid === null ? { kind: 'outside' } : { kind: 'session', pid }, tool: 'node', name: null, script: null, processes: 1, folder: [], startedAt: null, memoryBytes: null, stopPid: null });
const sampleOf = (mac: Partial<MacLoad> | null, over: Partial<LoadRead> = {}): LoadRead =>
  ({ status: 'read', sessions: {}, mac: mac && { ...MAC, ...mac }, ports: [], outsidePrograms: null, ...over });

const sessions = [sessionOf(1), sessionOf(2)];
/** The toolbar on one sample `ageMs` old, unless `held` says what came before it. */
function vitals(sample: LoadRead | null, { load = {}, platform = 'macos', ageMs = 0, held }: { load?: Partial<WorktreeLoadState>; platform?: 'macos' | 'linux' | 'windows'; ageMs?: number; held?: HeldSamples } = {}) {
  const state = { ...LOAD_PENDING, status: 'read', sample, ...load } as WorktreeLoadState;
  return vitalsOf(monitorOf({ load: state, platform, sessions }), held ?? heldSamples(NO_SAMPLES, sample, FIXTURE_NOW_MS - ageMs));
}
const kinds = (read: ReturnType<typeof vitalsOf>) => [read.cpu.kind, read.memory.kind, read.ports.kind];

describe('vitalsOf', () => {
  it.each([
    ['off', {}, 'off'],
    ['pending', {}, 'reading'],
    ['failed', {}, 'unread'],
    ['unsupported', {}, 'unread'],
    ['read', { platform: 'linux' }, 'unread'],
    ['pending', { platform: 'windows' }, 'unread'],
  ] as const)('shows no figure while load is %s (%j)', (status, on, kind) => {
    expect(kinds(vitals(null, { load: { status }, ...on }))).toEqual([kind, kind, kind]);
  });

  it('shows no figure for a sample without this computer', () => {
    expect(kinds(vitals(sampleOf(null)))).toEqual(['unread', 'unread', 'unread']);
  });

  it('waits for the second sample before it says cores', () => {
    const read = vitals(sampleOf({ cpuCores: null }));
    expect(kinds(read)).toEqual(['reading', 'figure', 'count']);
    expect(read.memory).toMatchObject({ used: '31', total: 64, cells: 16, staleSinceMs: null });
  });

  it('holds an older sample for its cores without its ports and outside names', () => {
    const named = sampleOf({}, { ports: [port(3000, 301)], outsidePrograms: { programs: [], more: null, system: null } as unknown as LoadRead['outsidePrograms'] });
    const { latest, withCores } = heldSamples(heldSamples(NO_SAMPLES, named, FIXTURE_NOW_MS), sampleOf({ cpuCores: null }), FIXTURE_NOW_MS);
    expect(latest!.sample.ports).toEqual([]);
    expect(withCores!.sample).toMatchObject({ mac: { cpuCores: 9 }, ports: null, outsidePrograms: null });
  });

  it('stands each session on the meter by number, then what no session holds', () => {
    const { cpu } = vitals(sampleOf({}, { sessions: { 301: own(1.8, 1), 302: own(3.6, 2) } }));
    expect(cpu).toMatchObject({
      used: '9.0',
      total: 18,
      cells: 18,
      parts: [
        { key: 'k1', from: 0, width: 10, hue: 1 },
        { key: 'k2', from: 10, width: 20, hue: 2 },
        { key: 'outside', from: 30, width: 20, hue: undefined },
      ],
    });
  });

  it('never fills past what is in use when the sessions say more', () => {
    const { cpu } = vitals(sampleOf({ cpuCores: 1.8 }, { sessions: { 301: own(9, 1), 302: own(9, 2) } }));
    expect(cpu).toMatchObject({ parts: [{ key: 'k1', from: 0, width: 10 }] });
  });

  it('marks the figure that overloads the computer', () => {
    const over = (cause: 'queue' | 'pressureCritical') => {
      const { cpu, memory } = vitals(sampleOf({}), { load: { judgement: { ...FIRST_JUDGEMENT, verdict: 'over', cause } } });
      return [cpu, memory].map(vital => vital.kind === 'figure' && vital.over);
    };
    expect(over('queue')).toEqual([true, false]);
    expect(over('pressureCritical')).toEqual([false, true]);
  });

  it('names the ports sessions hold, and counts the rest only when none does', () => {
    expect(vitals(sampleOf({}, { ports: [port(5173, 302), port(3000, 301), port(3000, 301), port(8080, null)] })).ports).toEqual({ kind: 'ports', held: [3000, 5173] });
    expect(vitals(sampleOf({}, { ports: [{ ...port(3000, 301), ports: [3000, 24678] }] })).ports).toEqual({ kind: 'ports', held: [3000, 24678] });
    expect(vitals(sampleOf({}, { ports: [port(8080, null)] })).ports).toEqual({ kind: 'count', count: 1 });
    expect(vitals(sampleOf({}, { ports: [{ ...port(5000, null), ports: [5000, 7000] }, port(5000, null)] })).ports).toEqual({ kind: 'count', count: 2 });
    expect(vitals(sampleOf({}, { ports: [] })).ports).toEqual({ kind: 'count', count: 0 });
    expect(vitals(sampleOf({}, { ports: null })).ports).toEqual({ kind: 'unread' });
  });

  it('keeps the figures of a hidden page with their age, and lets its ports go', () => {
    const before = sampleOf({}, { ports: [port(3000, 301)] });
    const old = vitals(before, { ageMs: 60_000 });
    expect(old).toMatchObject({ cpu: { staleSinceMs: FIXTURE_NOW_MS - 60_000 }, memory: { staleSinceMs: FIXTURE_NOW_MS - 60_000 }, ports: { kind: 'reading' } });

    // The first sample back has memory and ports but no cores: the old cores stay, still with their age.
    const back = sampleOf({ cpuCores: null }, { ports: [port(3000, 301)] });
    const held = heldSamples(heldSamples(NO_SAMPLES, before, FIXTURE_NOW_MS - 60_000), back, FIXTURE_NOW_MS);
    expect(vitals(back, { held })).toMatchObject({ cpu: { used: '9.0', staleSinceMs: FIXTURE_NOW_MS - 60_000 }, memory: { staleSinceMs: null }, ports: { held: [3000] } });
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

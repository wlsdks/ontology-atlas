import { expect, it } from 'vitest';

import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { factsOf } from '@/widgets/work-monitor';
import { FIXTURE_NOW_MS as NOW, sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';

import { sessionGroupsOf } from './glance';
import { barPartsOf, splitOf } from './split';

const GB = 1024 ** 3;
const load = (cpuCores: number, gb: number) => ({ cpuCores, memoryBytes: gb * GB, commands: [], groups: [] });
const program = (name: string, cpuCores: number, gb: number) => ({ name, app: null, plain: null, count: 1, cpuCores, memoryBytes: gb * GB });
const quiet = { state: 'quiet' as const, lastSignAtMs: NOW - 3_600_000 };
const sessions = [sessionOf(1), sessionOf(2), sessionOf(3, quiet), sessionOf(4, quiet)];
const sample: LoadRead = {
  status: 'read',
  sessions: { 301: load(3, 1), 302: load(1, 4), 303: load(0.25, 1), 304: load(0.25, 1) },
  mac: { cpuCores: 9, coreCount: 18, memoryUsedBytes: 28 * GB, memoryTotalBytes: 64 * GB, pressure: 'normal', gpuPercent: null, loadAverage1: null },
  ports: null,
  outsidePrograms: {
    programs: [program('zsh', 1.5, 0), program('bash', 1, 1)],
    rest: { programs: 4, count: 9, cpuCores: 0.5, memoryBytes: GB },
    agents: [{ tool: 'codex', folder: ['shop'], load: load(0.5, 2) }],
  },
  weights: [],
};
const split = (read: LoadRead, measure: 'cores' | 'gb') => {
  const facts = factsOf(read, sessions)!;
  return splitOf(facts, sessionGroupsOf(facts.sessions, NOW), measure);
};
const drawn = (read: LoadRead, measure: 'cores' | 'gb') => split(read, measure)?.parts.map(({ key, amount }) => `${key} ${amount}`);

it('splits what is used in the order of the rows, and the parts add up to the figure of the computer', () => {
  expect(drawn(sample, 'cores')).toEqual(['k1 3', 'k2 1', 'quiet 0.5', 'elsewhere 0.5', 'programs 3', 'system 1']);
  expect(split(sample, 'cores')).toMatchObject({ total: 18, used: 9 });
  expect(drawn(sample, 'gb')).toEqual(['k1 1', 'k2 4', 'quiet 2', 'elsewhere 2', 'programs 2', 'system 17']);
});

it('never draws more than is used, and nothing before the cores have a figure', () => {
  const mac = sample.mac!;
  expect(drawn({ ...sample, mac: { ...mac, cpuCores: 3.5 } }, 'cores')).toEqual(['k1 3', 'k2 0.5']);
  expect(drawn({ ...sample, mac: { ...mac, cpuCores: null } }, 'cores')).toBeUndefined();
});

it('tells nothing apart from macOS while the names are not read', () => {
  expect(drawn({ ...sample, outsidePrograms: null }, 'cores')).toEqual(['k1 3', 'k2 1', 'quiet 0.5', 'unnamed 4.5']);
});

it('gives a session its own part where it can be seen, or where it is chosen, and puts the others together', () => {
  const partsAt = (chosen: string | null) => barPartsOf(split(sample, 'cores')!, 180, chosen).map(({ key, from, width }) => [key, from, width]);
  expect(partsAt(null)).toEqual([['k1', 0, 30], ['sessions', 30, 15], ['elsewhere', 45, 5], ['programs', 50, 30], ['system', 80, 10]]);
  expect(partsAt('k2')).toEqual([['k1', 0, 30], ['k2', 30, 10], ['sessions', 40, 5], ['elsewhere', 45, 5], ['programs', 50, 30], ['system', 80, 10]]);
});

import { expect, it } from 'vitest';

import { sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';
import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';

import { placesUnder, roomFor, splitOf, withToldCores } from './split';

const GB = 1024 ** 3;
const load = (cpuCores: number, gb: number) => ({ cpuCores, memoryBytes: gb * GB, groups: [] });
const program = (name: string, cpuCores: number, gb: number) => ({ name, app: null, plain: null, count: 1, cpuCores, memoryBytes: gb * GB });
const one = sessionOf(1);
const two = sessionOf(2);
const sample: LoadRead = {
  status: 'read',
  sessions: { [one.agent.pid!]: load(3, 1), [two.agent.pid!]: load(1, 4) },
  mac: { cpuCores: 9, coreCount: 18, memoryUsedBytes: 28 * GB, memoryTotalBytes: 64 * GB, pressure: 'normal', gpuPercent: null, loadAverage1: null },
  ports: null,
  outsidePrograms: {
    programs: [program('zsh', 1.5, 0), program('bash', 1, 1), program('node', 0.5, 3)],
    rest: { programs: 4, count: 9, cpuCores: 0.5, memoryBytes: GB },
    agents: [{ tool: 'codex', folder: ['shop'], load: load(0.5, 2) }],
  },
  weights: [],
};
const drawn = (read: LoadRead, measure: 'cores' | 'gb', standsOut = (_name: string, amount: number) => amount >= 1) =>
  splitOf(read, [one, two], measure, standsOut)?.parts.map(({ key, amount }) => `${key} ${amount}`);

it('splits what is used in a fixed order whose parts add up to the figure of the computer', () => {
  expect(drawn(sample, 'cores')).toEqual([`${one.key} 3`, `${two.key} 1`, 'elsewhere 0.5', 'program:name:bash 1', 'program:name:zsh 1.5', 'programs 1', 'system 1']);
  expect(splitOf(sample, [one, two], 'cores', () => false)).toMatchObject({ total: 18, used: 9, left: 9 });
  expect(drawn(sample, 'gb', () => false)).toEqual([`${one.key} 1`, `${two.key} 4`, 'elsewhere 2', 'programs 5', 'system 16']);
});

it('never draws more than is used, and nothing before the cores have a figure', () => {
  const mac = sample.mac!;
  expect(drawn({ ...sample, mac: { ...mac, cpuCores: 3.5 } }, 'cores')).toEqual([`${one.key} 3`, `${two.key} 0.5`]);
  expect(drawn({ ...sample, mac: { ...mac, cpuCores: null } }, 'cores')).toBeUndefined();
});

it('begins with the cores the foot of the window already says, as one part', () => {
  const first = { ...sample, mac: { ...sample.mac!, cpuCores: null } };
  const told = { cpuPercent: 50, memoryPercent: 44, memoryUsedGb: 28, memoryTotalGb: 64, isMemoryShort: false, ports: null };
  expect(drawn(withToldCores(first, told), 'cores')).toEqual(['unnamed 9']);
  expect(withToldCores(first, { ...told, cpuPercent: null })).toBe(first);
  expect(withToldCores(first, 'reading')).toBe(first);
});

it('tells nothing apart from macOS while the names are not read', () => {
  expect(drawn({ ...sample, outsidePrograms: null }, 'cores')).toEqual([`${one.key} 3`, `${two.key} 1`, 'unnamed 5']);
});

it('changes the place of a name only once the width is clearly past the limit', () => {
  expect(roomFor(100, [50, 100])).toBe(2);
  expect([95, 94, 93].map((width) => roomFor(width, [50, 100], 2))).toEqual([2, 2, 1]);
  expect([105, 106].map((width) => roomFor(width, [50, 100], 1))).toEqual([1, 2]);
  expect(roomFor(20, [50, 100], 2)).toBe(0);
});

it('sets names under the bar each under its part, and after the one before it where they would meet', () => {
  expect(placesUnder([{ from: 0, width: 60 }, { from: 20, width: 40 }, { from: 300, width: 40 }], 12)).toEqual([0, 72, 300]);
});

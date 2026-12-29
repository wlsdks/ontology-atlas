import { expect, it } from 'vitest';

import type { PortLine } from '@/widgets/work-monitor';

import { appGroupsOf, evenRows, factOf, hourMarksOf, inTabOrder, portOf, sinceOf } from './ports';

const line = (port: number, patch: Partial<PortLine> = {}): PortLine => ({ key: `${port}`, ports: [port], session: null, holder: 'outside', isServer: false, isAirplay: false, tool: 'other', name: 'Sample', app: null, script: null, folder: null, startedAtMs: null, memoryBytes: null, server: null, ...patch });

it('takes a whole number of a port and nothing else', () => {
  expect(['3748', '65535', '0', '65536', '37a', ''].map(portOf)).toEqual([3748, 65535, null, null, null, null]);
});

it('names the program that listens before what trying the port told', () => {
  const tried = new Map([[3000, 'taken'], [4000, 'free']] as const);
  const held = line(3000);
  expect([3000, 4000, 5000].map((port) => factOf(port, [held], tried))).toEqual([{ kind: 'held', line: held }, { kind: 'free' }, null]);
  expect(factOf(3000, [], tried)).toEqual({ kind: 'taken' });
});

it('puts the services of macOS in one group and the servers with the longest first', () => {
  const groups = appGroupsOf([line(7000, { holder: 'macos', name: 'a' }), line(5000, { holder: 'macos', name: 'b' }), line(6768)]);
  expect(groups.map(({ name, ports }) => [name, ports.map(({ port }) => port)])).toEqual([[null, [5000, 7000]], ['Sample', [6768]]]);
  expect(inTabOrder([line(1, { startedAtMs: 20 }), line(2, { startedAtMs: 10 }), line(3)]).map(({ key }) => key)).toEqual(['2', '1', '3']);
});

it('fills every row of the apps', () => {
  const sizes = (count: number, most: number) => evenRows(Array.from({ length: count }), most).map((row) => row.length);
  expect([5, 6, 7, 0].map((count) => sizes(count, 5))).toEqual([[5], [3, 3], [4, 3], []]);
  expect(sizes(7, 3)).toEqual([3, 2, 2]);
});

it('marks the hours of the last day but none that lies on the word at an end', () => {
  const now = new Date(2026, 11, 29, 9, 59).getTime();
  expect(hourMarksOf(now).map(({ hour }) => hour)).toEqual([12, 18, 0, 6]);
  expect(hourMarksOf(new Date(2026, 11, 29, 13, 0).getTime()).map(({ hour }) => hour)).toEqual([18, 0, 6]);
});

it('says since when by the clock for two days, then by the date', () => {
  const now = new Date(2026, 11, 29, 9, 59).getTime();
  const since = (day: number) => sinceOf(new Date(2026, 11, day, 14, 9).getTime(), now, 'en');
  expect([since(28), since(27)]).toEqual([{ on: 'yesterday', time: '14:09' }, { on: 'day', date: 'December 27' }]);
});

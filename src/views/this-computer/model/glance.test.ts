import { expect, it } from 'vitest';

import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { factsOf } from '@/widgets/work-monitor';
import { FIXTURE_NOW_MS as NOW, sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';

import { deedRoom, orderAfter, programRoom, sessionGroupsOf } from './glance';

const GB = 1024 ** 3;
const SECOND = 1000;
const session = sessionOf(1);

const READING: LoadRead = {
  status: 'read', ports: null, sessions: {}, outsidePrograms: null, weights: [],
  mac: { cpuCores: 4, coreCount: 18, memoryUsedBytes: 20 * GB, memoryTotalBytes: 64 * GB, pressure: 'normal', gpuPercent: null, loadAverage1: null },
};

it('keeps each program in its place until it is clearly out of the heaviest', () => {
  const first = orderAfter([], ['a', 'b', 'c', 'd', 'e', 'f', 'g'], 3);
  expect(first).toEqual(['a', 'b', 'c']);
  expect(orderAfter(first, ['d', 'c', 'e', 'a', 'b', 'f', 'g'], 3)).toEqual(['a', 'b', 'c']);
  expect(orderAfter(first, ['d', 'c', 'e', 'a', 'f', 'g', 'b'], 3)).toEqual(['a', 'd', 'c']);
  expect(orderAfter(first, ['c'], 3)).toEqual(['c']);
});

it('puts sessions that have been quiet for ten minutes on one row, unless there is only one', () => {
  const quiet = (number: number, minutes: number) => sessionOf(number, { state: 'quiet', lastSignAtMs: NOW - minutes * 60 * SECOND });
  const groups = (sessions: ReturnType<typeof sessionOf>[], chosen: string | null = null) => {
    const { active, quiet: folded } = sessionGroupsOf(factsOf(READING, sessions)!.sessions, NOW, chosen);
    return [active, folded].map((each) => each.map(({ session: { number } }) => number));
  };
  expect(groups([session, quiet(2, 11), quiet(3, 30), quiet(4, 5)])).toEqual([[1, 4], [2, 3]]);
  expect(groups([session, quiet(2, 11)])).toEqual([[1, 2], []]);
  expect(groups([quiet(1, 11), quiet(2, 11), quiet(3, 30)], 'k2'), 'the open one keeps its row').toEqual([[2], [1, 3]]);
});

it('gives programs as many rows as fit once every strip is at its most, and never fewer than five', () => {
  expect(programRoom(935, 4, 1)).toBe(5);
  expect(programRoom(192 + 3 * 68 + 4 * 56 + 45 + 12 * 45, 4, 1)).toBe(10);
  expect(programRoom(192 + 3 * 68 + 4 * 56 + 45 + 12 * 45 - 1, 4, 1)).toBe(9);
  expect(programRoom(692, 14, 3)).toBe(5);
});

it('gives the rows of a list without programs as many deeds as fit, three at most and none in a low one', () => {
  expect([deedRoom(942, 5, 0, 0), deedRoom(942, 2, 0, 0), deedRoom(692, 5, 0, 0), deedRoom(942, 4, 1, 3), deedRoom(692, 12, 0, 0), deedRoom(942, 0, 5, 0)]).toEqual([3, 3, 1, 2, 0, 3]);
});

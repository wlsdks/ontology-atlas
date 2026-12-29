import { expect, it } from 'vitest';

import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { factsOf, leadOf, shareOf } from '@/widgets/work-monitor';
import { FIXTURE_NOW_MS as NOW, sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';

import { holdGlance, NOTHING_HELD, orderAfter, sessionGroupsOf, type Held } from './glance';
import { reachAfter } from './reach';

const GB = 1024 ** 3;
const SECOND = 1000;
const session = sessionOf(1);

const readingOf = (heaviest: 'session' | 'program', cpuCores: number | null = 4, programGb = 1): LoadRead => {
  const who = [{ who: { kind: 'session', pid: session.agent.pid! }, share: 0.2 }, { who: { kind: 'program', name: 'zsh', app: null }, share: 0.1 }] as LoadRead['weights'];
  return {
    status: 'read', ports: null,
    mac: { cpuCores, coreCount: 18, memoryUsedBytes: 20 * GB, memoryTotalBytes: 64 * GB, pressure: 'normal', gpuPercent: null, loadAverage1: null },
    sessions: { [session.agent.pid!]: { cpuCores: 3, memoryBytes: GB, groups: [] } },
    outsidePrograms: { programs: [{ name: 'zsh', app: null, plain: 'terminal', count: 1, cpuCores: 1, memoryBytes: programGb * GB }], rest: null, agents: [] },
    weights: heaviest === 'session' ? who : who.toReversed(),
  };
};
const after = (held: Held, sample: LoadRead, seconds: number) => holdGlance(held, sample, factsOf(sample, [session])!, NOW + seconds * SECOND);
const [bySession, byProgram] = [leadOf.session(session.key), leadOf.program('plain:terminal')];

it('names another as the one that uses most only after it led three readings', () => {
  let held: Held = NOTHING_HELD;
  const leads = (['session', 'program', 'program', 'session', 'program', 'program', 'program'] as const).map((heaviest, index) => {
    held = after(held, readingOf(heaviest), index * 5);
    return held.lead;
  });
  expect(leads).toEqual([bySession, bySession, bySession, bySession, bySession, bySession, byProgram]);
});

it('counts one reading once, though the sessions change under it', () => {
  const first = after(NOTHING_HELD, readingOf('session'), 0);
  const sample = readingOf('program');
  let held = first;
  for (let again = 0; again < 5; again += 1) held = holdGlance(held, sample, factsOf(sample, [session])!, NOW);
  expect(held.lead).toBe(bySession);
});

it('names nobody before there are CPU figures, and takes the first reading that has them', () => {
  const held = after(NOTHING_HELD, readingOf('program', null), 0);
  expect(held.lead).toBeNull();
  expect(after(held, readingOf('session'), 1).lead).toBe(bySession);
});

it('keeps each program in its place until it is clearly out of the heaviest', () => {
  const first = orderAfter([], ['a', 'b', 'c', 'd', 'e', 'f', 'g'], 3);
  expect(first).toEqual(['a', 'b', 'c']);
  expect(orderAfter(first, ['d', 'c', 'e', 'a', 'b', 'f', 'g'], 3)).toEqual(['a', 'b', 'c']);
  expect(orderAfter(first, ['d', 'c', 'e', 'a', 'f', 'g', 'b'], 3)).toEqual(['a', 'd', 'c']);
  expect(orderAfter(first, ['c'], 3)).toEqual(['c']);
});

it('puts sessions that have been quiet for ten minutes on one row, unless there is only one', () => {
  const quiet = (number: number, minutes: number) => sessionOf(number, { state: 'quiet', lastSignAtMs: NOW - minutes * 60 * SECOND });
  const groups = (sessions: ReturnType<typeof sessionOf>[]) => {
    const { active, quiet: folded } = sessionGroupsOf(factsOf(readingOf('session'), sessions)!.sessions, NOW);
    return [active, folded].map((each) => each.map(({ session: { number } }) => number));
  };
  expect(groups([session, quiet(2, 11), quiet(3, 30), quiet(4, 5)])).toEqual([[1, 4], [2, 3]]);
  expect(groups([session, quiet(2, 11)])).toEqual([[1, 2], []]);
});

it('raises the scale at once and lowers it only when all of a minute is clearly under a step', () => {
  expect(reachAfter(0, [0.17])).toBe(0.2);
  expect(reachAfter(0.2, [0.21])).toBe(0.25);
  // Back and forth over the step at 0.16.
  expect([0.155, 0.162, 0.15].map((peak) => reachAfter(0.2, [peak]))).toEqual([0.2, 0.2, 0.2]);
  expect(reachAfter(0.2, [0.14])).toBe(0.16);
  expect(reachAfter(0, [1.3])).toBe(1.3);
});

it('cuts no row: the scale reaches past the longest of them', () => {
  const sample = readingOf('program', 4, 18);
  const held = after(NOTHING_HELD, sample, 0);
  const facts = factsOf(sample, [session])!;
  expect(held.reach).toBeGreaterThanOrEqual(Math.max(shareOf(facts.system), shareOf(facts.programs![0]!.uses)));
});

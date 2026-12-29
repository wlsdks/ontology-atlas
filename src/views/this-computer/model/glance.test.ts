import { expect, it } from 'vitest';

import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { FIXTURE_NOW_MS as NOW, sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';

import { agentsAtTurn, factsOf, holdGlance, keepPlaces, leadOf, NOTHING_HELD, programKey, usesOf, type Held } from './glance';
import { answerPlace, barsOf, heightsOf, NO_REACH, openSessionsOf, reachAfter, shareOf, widthsOf } from './glance-layout';

const GB = 1024 ** 3;
const SECOND = 1000;

it('keeps who left in an empty place for a minute, then gives it to the heaviest that waits, and moves nobody', () => {
  const first = keepPlaces([], ['a', 'b', 'c', 'd'], 3, NOW);
  const gone = keepPlaces(first, ['d', 'c', 'a'], 3, NOW + SECOND);
  expect(gone.map(({ key, goneMs }) => [key, goneMs])).toEqual([['a', null], ['b', NOW + SECOND], ['c', null]]);
  expect(keepPlaces(gone, ['b', 'a', 'c'], 3, NOW + 2 * SECOND)[1]).toEqual({ key: 'b', goneMs: null });
  expect(keepPlaces(gone, ['d', 'c', 'a'], 3, NOW + 62 * SECOND).map(({ key }) => key)).toEqual(['a', 'd', 'c']);
  expect(keepPlaces(first, ['d', 'a', 'b', 'c'], 3, NOW, 'd').map(({ key }) => key)).toEqual(['a', 'b', 'c', 'd']);
});

const session = sessionOf(1);
const readingOf = (heaviest: 'session' | 'program', cpuCores: number | null = 4): LoadRead => {
  const who = [{ who: { kind: 'session', pid: session.agent.pid! }, share: 0.2 }, { who: { kind: 'program', name: 'zsh', app: null }, share: 0.1 }] as LoadRead['weights'];
  return {
    status: 'read', ports: null,
    mac: { cpuCores, coreCount: 18, memoryUsedBytes: 20 * GB, memoryTotalBytes: 64 * GB, pressure: 'normal', gpuPercent: null, loadAverage1: null },
    sessions: { [session.agent.pid!]: { cpuCores: 3, memoryBytes: GB, groups: [{ tool: 'rust', count: 1, cpuCores: 3, memoryBytes: GB }] } },
    outsidePrograms: { programs: [{ name: 'zsh', app: null, plain: 'terminal', count: 1, cpuCores: 1, memoryBytes: GB }], rest: null, agents: [] },
    weights: heaviest === 'session' ? who : who.toReversed(),
  };
};

it('names another as the one that uses most only after it led three readings', () => {
  let held: Held = NOTHING_HELD;
  const leads = (['session', 'program', 'program', 'session', 'program', 'program', 'program'] as const).map((heaviest, index) => {
    const sample = readingOf(heaviest);
    held = holdGlance(held, { sample, facts: factsOf(sample, [session]), width: 1600, nowMs: NOW + index * 5 * SECOND, pressed: new Set(), isPointed: false });
    return held.lead;
  });
  const [bySession, byProgram] = [leadOf.session(session.key, 'rust'), leadOf.program('plain:terminal')];
  expect(leads).toEqual([bySession, bySession, bySession, bySession, bySession, bySession, byProgram]);
});

it('takes the order of the first reading that has CPU figures', () => {
  const before = readingOf('program', null);
  const held = holdGlance(NOTHING_HELD, { sample: before, facts: factsOf(before, [session]), width: 1600, nowMs: NOW, pressed: new Set(), isPointed: false });
  const whole = readingOf('session');
  expect(holdGlance(held, { sample: whole, facts: factsOf(whole, [session]), width: 1600, nowMs: NOW + SECOND, pressed: new Set(), isPointed: false }).lead).toBe(leadOf.session(session.key, 'rust'));
});

it('folds quiet sessions, then the lightest at work until the right side has its room, never one a person opened', () => {
  const at = (key: string, share: number, isQuiet = false) => ({ key, share, isQuiet });
  expect(openSessionsOf([at('a', 1), at('b', 2, true)], new Set(), 1604)).toEqual(['a']);
  const busy = [at('a', 0.3), at('b', 1), at('c', 0.6), at('d', 0.5)];
  expect(openSessionsOf(busy, new Set(), 1604)).toEqual(['b', 'c']);
  expect(openSessionsOf(busy, new Set(['a']), 1604)).toEqual(['a', 'b']);
  expect(openSessionsOf(busy, new Set(), 1000)).toEqual(['b']);
});

it('stands every area on one scale that leaves room for its figure, its names and the commands', () => {
  const box = { width: 1604, height: 745 };
  const { widths, heights } = { widths: widthsOf(['a', 'b'], new Set(['a']), box.width), heights: heightsOf(box, { sessions: 0.16, programs: 0.08, agents: 0.063 }, { commands: 3, hasSessions: true }, { sessions: 0, programs: 0, agents: 0 }) };
  expect(widths.sessions).toMatchObject([{ left: 0, width: 350 }, { left: 398, width: 100 }]);
  expect(widths.right).toEqual({ left: 546, width: 1058 });
  expect(heights.sessionsGround - 0.16 * heights.full).toBeGreaterThanOrEqual(75);
  expect(heights.programsGround - 0.08 * heights.full).toBeGreaterThanOrEqual(75);
  expect(heights.agentsGround - 0.063 * heights.full).toBeGreaterThan(heights.agentsHead + 28);
  expect(heights.doors.disk + heights.doors.height).toBe(box.height - 22);
});

it('puts the answer beside its column, and over it where a neighbour or the edge is in the way', () => {
  const column = (left: number, cores: number) => ({ left, unit: 117, bar: 37, cores, gb: 0, coresShare: cores / 3, gbShare: 0 });
  const on = { full: 400, ground: 500, edge: 374, height: 60, stays: false };
  expect(answerPlace([column(0, 2.8), column(117, 0.7)], 0, on).isOver).toBe(false);
  const over = answerPlace([column(0, 2.5), column(117, 2.8)], 0, on);
  expect(over.isOver).toBe(true);
  expect(over.top + 60).toBeLessThan(500 - (2.8 / 3) * 400 - 22);
  expect(answerPlace([column(0, 0.7), column(300, 2.8)], 1, on).isOver).toBe(true);
});

it('stands a bar that is alone in the middle, and the answer clear of it', () => {
  const uses = (cores: number | null, gb: number) => ({ cores, gb, coresShare: cores === null ? null : cores / 18, gbShare: gb / 64 });
  expect(barsOf(uses(2, 3), 38)).toEqual({ cores: -39, gb: 1 });
  expect(barsOf(uses(0.04, 3), 38)).toEqual({ cores: null, gb: -19 });
  expect(barsOf(uses(null, 3), 38)).toEqual({ cores: null, gb: -19 });
  expect(barsOf(uses(2, 0.04), 38)).toEqual({ cores: -19, gb: null });
  const on = { full: 400, ground: 500, edge: 600, height: 24, stays: false };
  for (const alone of [uses(3, 0), uses(0, 9)]) expect(answerPlace([{ left: 0, unit: 100, bar: 38, ...alone }], 0, on).left).toBeGreaterThan(50 + 19 + 8);
});

it('cuts no session at any width: each stands whole in a turn of its own, the one that leads in the first', () => {
  const keys = ['a', 'b', 'c', 'd', 'e'];
  for (const width of [916, 1156, 1388, 1604]) {
    const seen = new Set<string>();
    for (let turn = 0; turn < keys.length; turn += 1) {
      const { sessions, sessionsRoom, moreSessions, moreAt } = widthsOf(keys, new Set(['b']), width, 'e', turn);
      expect(sessions.at(-1)!.left + sessions.at(-1)!.width).toBeLessThanOrEqual(sessionsRoom);
      if (moreSessions > 0) expect(moreAt + 100).toBeLessThanOrEqual(sessionsRoom);
      expect(sessions.length + moreSessions).toBe(keys.length);
      if (turn === 0) expect(sessions.map(({ key }) => key)).toContain('b');
      for (const { key } of sessions) seen.add(key);
    }
    expect(seen.size).toBe(keys.length);
  }
});

it('shows the same share of this computer as high for cores as for memory, and none where the cores were not read', () => {
  const { mac } = readingOf('session');
  expect(shareOf(usesOf({ cpuCores: 9, memoryBytes: 0 }, mac))).toBe(shareOf(usesOf({ cpuCores: 0, memoryBytes: 32 * GB }, mac)));
  const facts = factsOf({ ...readingOf('session'), sessions: { [session.agent.pid!]: { cpuCores: null, memoryBytes: GB, groups: [] } } }, [session]);
  expect(facts.sessions[0]!.total).toMatchObject({ cores: null, coresShare: null, gb: 1 });
});

it('raises the scale at once and lowers it only when all of a minute is clearly under a step', () => {
  const at = (sessions: number) => ({ ...NO_REACH, sessions });
  expect(reachAfter(NO_REACH, [at(0.17)]).sessions).toBe(0.2);
  expect(reachAfter(at(0.2), [at(0.21)]).sessions).toBe(0.25);
  // Back and forth over the step at 0.16.
  expect([0.155, 0.162, 0.15].map((peak) => reachAfter(at(0.2), [at(peak)]).sessions)).toEqual([0.2, 0.2, 0.2]);
  expect(reachAfter(at(0.2), [at(0.14)]).sessions).toBe(0.16);
  expect(reachAfter(NO_REACH, [at(1.3)]).sessions).toBe(1.3);
});

it('keeps an app and a program of one name apart', () => {
  const named = { name: 'zsh', plain: null, count: 1, cpuCores: 0, memoryBytes: 0 };
  expect(new Set([{ ...named, app: 'zsh' }, { ...named, app: null }].map(programKey)).size).toBe(2);
});

it('shows the agents without room in turns, then those held again', () => {
  const agent = (folder: string, gb: number) => ({ tool: 'codex' as const, folder: [folder], load: { cpuCores: 0, memoryBytes: gb * GB, groups: [] } });
  const agents = ['a', 'b', 'c', 'd'].map((folder, index) => agent(folder, 4 - index));
  const sample: LoadRead = { ...readingOf('session'), outsidePrograms: { programs: [], rest: null, agents } };
  const facts = factsOf(sample, []);
  const held: Held = { ...NOTHING_HELD, agents: [{ key: 'codex:a', goneMs: null }] };
  expect([0, 1, 2, 3].map((turn) => agentsAtTurn(held, facts, 2, turn).map(({ key }) => key))).toEqual([['codex:a'], ['codex:b', 'codex:c'], ['codex:d'], ['codex:a']]);
});

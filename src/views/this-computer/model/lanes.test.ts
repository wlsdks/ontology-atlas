import { describe, expect, it } from 'vitest';

import type { HeldHand } from '@/shared/lib/work-status/signals/step-trail';
import type { StepKind, TrailStep, WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';
import type { MonitorSession, PortLine } from '@/widgets/work-monitor';
import { checkKeyOf, NO_CHECKS } from '@/widgets/work-monitor/model/checks/check-record';
import { FIXTURE_NOW_MS as NOW, sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';

import { commitsMade } from './commits';
import { goingOn, happenedIn } from './happened';
import { laneWords, leadsPast, markPlaces } from './lane-words';
import { laneOf, type Lane } from './lanes';
import type { EndedServer } from './ports';
import { stepsOf } from './steps';

const S = 1000;
const MIN = 60 * S;
const window = { fromMs: NOW - 15 * MIN, toMs: NOW };

let seq = 0;
const step = (line: string, fromAgoS: number, toAgoS: number | null, patch: Partial<TrailStep> = {}, kind: StepKind | null = /test/.test(line) ? 'test' : /build/.test(line) ? 'build' : null): TrailStep => ({
  seq: (seq += 1), tool: 'Bash', failed: false, behind: null, endIsProof: false,
  line: { words: line.split(' '), description: null, scriptLines: null, kind },
  startedAtMs: NOW - fromAgoS * S,
  endedAtMs: toAgoS === null ? null : NOW - toAgoS * S,
  ...patch,
});
const stepsBy = (...all: [session: MonitorSession, steps: TrailStep[]][]) =>
  stepsOf(all.map(([session]) => session), new Map<string, HeldHand>(all.map(([{ agent }, steps]) => [`${agent.pid}:0`, { pid: agent.pid!, subagent: null, knownSinceMs: 0, steps }])), NO_CHECKS);
const ago = (atMs: number) => (NOW - atMs) / S;
const [one, two] = [sessionOf(1), sessionOf(2)];

describe('a lane', () => {
  const lane = (session: MonitorSession, steps: TrailStep[]) => laneOf(session, stepsBy([session, steps]), [], window);

  it('has a block for a test or a build of 20 s, and none for what is short, waits or has no kind', () => {
    const { blocks } = lane(one, [step('pnpm test', 500, 400), step('pnpm test', 300, 290), step('sleep 200', 300, 100), step('node serve.mjs', 90, 20), step('pnpm build', 40, null)]);
    expect(blocks.map(({ kind, fromMs, toMs }) => [kind, ago(fromMs), ago(toMs)])).toEqual([['test', 500, 400], ['build', 40, 0]]);
  });

  it('draws the time a check waited for its turn apart from the time it ran', () => {
    const held = step('pnpm test', 500, null);
    const known = { key: checkKeyOf(null, held), kind: 'test', words: 'pnpm test', startedAtMs: held.startedAtMs, cores: 1, memoryBytes: 1, idleFromMs: null, curve: [], processStartedAtMs: held.startedAtMs, waitedFromMs: NOW - 500 * S } as const;
    const blocksOf = (cameAtMs: number | null) => {
      const record = new Map([[one.key, { running: [{ ...known, cameAtMs, isWaiting: cameAtMs === null }], ended: [], handingOver: null, edits: new Map(), seenFromMs: 0, seenToMs: NOW }]]);
      const steps = stepsOf([one], new Map([['0', { pid: one.agent.pid!, subagent: null, knownSinceMs: 0, steps: [held] }]]), record);
      return laneOf(one, steps, [], window).blocks.map(({ isWait, fromMs, toMs }) => [isWait, ago(fromMs), ago(toMs)]);
    };
    expect(blocksOf(null)).toEqual([[true, 500, 0]]);
    expect(blocksOf(NOW - 200 * S)).toEqual([[true, 500, 200], [false, 200, 0]]);
  });

  it('keeps the longest of blocks at one time', () => {
    expect(lane(one, [step('pnpm build', 500, 400), step('pnpm test', 450, 200)]).blocks.map(({ kind }) => kind)).toEqual(['test']);
  });

  it('is alive from the first sign to the last, and to now only while that is a minute old or a command runs', () => {
    const steps = [step('ls', 700, 699), step('ls', 600, 599), step('ls', 200, 199)];
    const signs = (of: Lane) => of.signs.map(({ fromMs, toMs }) => [ago(fromMs), ago(toMs)]);
    const last = (agoS: number | null) => sessionOf(1, { lastSignAtMs: agoS === null ? null : NOW - agoS * S });
    expect(signs(lane(last(190), steps))).toEqual([[700, 599], [200, 190]]);
    expect(signs(lane(last(100), steps))).toEqual([[700, 599], [200, 100]]);
    expect(signs(lane(last(100), [...steps, step('Reading', 90, null, { tool: 'WebFetch' })]))).toEqual([[700, 599], [200, 90]]);
    expect(signs(lane(last(50), [step('ls', 60, 59)]))).toEqual([[60, 0]]);
    expect(signs(lane(last(-3), [])), 'a sign after the last sample').toEqual([[0, 0]]);
    expect(signs(lane(last(null), [...steps, step('node serve.mjs', 150, null)]))).toEqual([[700, 599], [200, 0]]);
  });

  it('marks a failed command when it ended, and never says that the step a session asks about ran', () => {
    expect(lane(one, [step('pnpm test', 40, 30, { failed: true }), step('src/a.ts', 20, 19, { tool: 'Read', failed: true, behind: null, endIsProof: false })]).failures.map(ago)).toEqual([30]);
    const asking = sessionOf(1, { ask: { kind: 'outside', sinceMs: NOW - 100 * S } as MonitorSession['agent']['ask'] });
    const held = lane(asking, [step('pnpm test', 100, null)]);
    expect([held.blocks, held.waits]).toEqual([[], { fromMs: NOW - 100 * S, toMs: NOW }]);
  });

  it('writes a word with less room in its block before it loses it', () => {
    const at = (agoS: number) => NOW - agoS * S;
    const block = (key: string, fromAgoS: number, toAgoS: number) => ({ key, kind: 'test' as const, isWait: false, isNamed: true, fromMs: at(fromAgoS), toMs: at(toAgoS) });
    const words = laneWords({ signs: [], waits: null, commits: [], failures: [], blocks: [block('long', 900, 60), block('short', 45, 5), block('last', 3, 0)] }, window, 900, { kind: () => '테스트', commits: () => '', failed: '' });
    expect(words.map(({ key, place }) => [key, place])).toEqual([['long', 'inside'], ['short', 'inside']]);
  });

  it('writes a word in its block, else beside it, and never over a mark or a word', () => {
    const at = (agoS: number) => NOW - agoS * S;
    const words = laneWords({
      signs: [], waits: null, failures: [at(600), at(695)],
      blocks: [{ key: 'wide', kind: 'test', isWait: false, isNamed: true, fromMs: at(900), toMs: at(700) }, { key: 'thin', kind: 'test', isWait: false, isNamed: true, fromMs: at(500), toMs: at(480) }, { key: 'last', kind: 'test', isWait: false, isNamed: true, fromMs: at(20), toMs: at(0) }],
      commits: [{ atMs: at(470), count: 1 }],
    }, window, 900, { kind: () => 'Test', commits: () => 'Commit', failed: 'Failed' });
    const by = Object.fromEntries(words.map(({ key, x, place }) => [key, [place, Math.round(x)]]));
    expect(by.wide).toEqual(['inside', 8]);
    expect(by[`failure:${at(600)}`]).toEqual(['beside', 310]);
    expect(by.thin![0]).toBe('beside');
    expect(by.thin![1], 'left of its block, since the commit stands right of it').toBeLessThan(400);
    expect(by.last![1]).toBeLessThan(880);
    expect(by[`commit:${at(470)}`]![1]).toBeGreaterThan(430);
  });
});

it('sets a mark on the edge of a block in the gap beside it, and leaves one with no gap where it is', () => {
  const at = (agoS: number) => NOW - agoS * S;
  const block = (fromAgoS: number, toAgoS: number) => ({ key: `${fromAgoS}`, kind: 'test' as const, isWait: false, isNamed: true, fromMs: at(fromAgoS), toMs: at(toAgoS) });
  const places = markPlaces({ signs: [], waits: null, blocks: [block(900, 700), block(300, 200), block(195, 100), block(84, 50)], commits: [{ atMs: at(298), count: 1 }, { atMs: at(500), count: 1 }], failures: [at(700), at(198), at(85)] }, window, 900);
  expect([298, 500, 700, 198, 85].map((agoS) => Math.round(places.get(at(agoS))!))).toEqual([591, 400, 209, 702, 808]);
});

it('leads the line of the high past no block of another session, and not beside now', () => {
  const at = (agoS: number) => NOW - agoS * S;
  const lane = laneOf(one, stepsBy([one, [step('pnpm test', 500, 400)]]), [], window);
  const leads = (over: Lane[], agoS: number) => leadsPast(over, at(agoS), window, 900);
  expect([leads([lane], 450), leads([], 450), leads([lane], 300), leads([], 20), leads([], 24)]).toEqual([false, true, true, false, true]);
});

describe('commits', () => {
  const activity = (...agoS: number[]): WorktreeActivity => ({ stamp: '', commits: agoS.map(each => ({ hash: `h${each}`, subject: `c${each}`, at: NOW / S - each })), onBase: false, uncommitted: 0, latestFile: null, files: [], removedFiles: [], readAtMs: 0, behind: 0, unpushed: 0, committedFiles: [], committedCount: 0, inBase: false, whole: true });
  const read = new Map([['feat-sample-1', activity(300, 100)], ['feat-sample-2', activity(300, 50, 2000)], ['main', { ...activity(20), onBase: true }]]);
  const made = (sessions: MonitorSession[]) => commitsMade({ sessions, activity: read }, window).map(({ hash, session }) => [hash, session?.number ?? null]);

  it('are told once, and by a session only when it is alone in its worktree since before them', () => {
    expect(made([one, two])).toEqual([['h300', 2], ['h100', 1], ['h50', 2]]);
    expect(made([one, two, sessionOf(3, { worktreeId: 'main', worktreeIds: ['main', 'feat-sample-2'] })])).toEqual([['h300', 1], ['h100', 1], ['h50', null]]);
    expect(made([sessionOf(1, { startedAtMs: NOW - 60 * S })])).toEqual([['h300', null], ['h100', null], ['h50', null]]);
  });
});

describe('what happened', () => {
  const told = (more: Partial<Parameters<typeof happenedIn>[0]>) => happenedIn({ steps: [], commits: [], quiet: [], servers: [], endedServers: [], high: null, ...more }, window);

  it('tells who waits first, then what runs, the longest first', () => {
    const asking = sessionOf(3, { group: 'needsYou', ask: { kind: 'outside', sinceMs: NOW - 5 * S } as MonitorSession['agent']['ask'] });
    const steps = stepsBy([one, [step('pnpm test', 40, null)]], [two, [step('pnpm build', 90, null), step('node serve.mjs', 95, null)]]);
    expect(goingOn([one, two, asking], steps).map(({ is, session }) => [is, session.number])).toEqual([['waits', 3], ['runs', 2], ['runs', 1]]);
  });

  it('tells one change a session and minute, with how many files besides', () => {
    const change = (file: string, agoS: number) => step(file, agoS, agoS, { tool: 'Edit' });
    const events = told({ steps: stepsBy([one, [change('a', 300), change('b', 298), change('a', 296), change('c', 200)]]) });
    expect(events.map((event) => event.is === 'changed' && [event.file, event.more])).toEqual([['c', 0], ['a', 1]]);
  });

  it('is newest first, at most fifteen, and only of the window', () => {
    const steps = stepsBy([one, Array.from({ length: 20 }, (_, index) => step('pnpm test', 1000 - index * 40, 990 - index * 40))]);
    const events = told({ steps });
    expect(events).toHaveLength(15);
    expect(ago(events[0]!.atMs)).toBe(230);
    expect(told({ servers: [{ key: '1', isServer: true, startedAtMs: NOW - 20 * MIN }, { key: '2', isServer: false, startedAtMs: NOW }] as PortLine[] })).toEqual([]);
  });

  it('tells the start and the end of a server that is gone, and only the start of one whose row still runs', () => {
    const gone = { key: 'ended', ports: [3004], startedAtMs: NOW - 90 * S, endedFromMs: NOW - 35 * S, endedToMs: NOW - 30 * S } as unknown as EndedServer;
    const facts = (events: ReturnType<typeof told>) => events.map(({ is, atMs }) => [is, ago(atMs)]);
    expect(facts(told({ endedServers: [gone] }))).toEqual([['serverEnded', 30], ['server', 90]]);
    expect(facts(told({ endedServers: [{ ...gone, startedAtMs: NOW - 20 * MIN }] }))).toEqual([['serverEnded', 30]]);
    expect(facts(told({ endedServers: [{ ...gone, endedToMs: NOW - 16 * MIN, startedAtMs: NOW - 20 * MIN }] }))).toEqual([]);
    expect(facts(told({ endedServers: [gone], servers: [{ ...gone, key: '1', isServer: true } as unknown as PortLine] }))).toEqual([['server', 90]]);
  });

  it('names what the holder of the high ran then, and nothing where it ran nothing of a kind', () => {
    const high = { moment: { atMs: NOW - 60 * S, value: 9, parts: [8] }, holder: one };
    const kindOf = (steps: TrailStep[]) => told({ steps: stepsBy([one, steps]), high }).find(({ is }) => is === 'high');
    expect(kindOf([step('pnpm build', 90, 30)])).toMatchObject({ kind: 'build' });
    expect(kindOf([step('node serve.mjs', 90, 30), step('pnpm build', 20, 10)])).toMatchObject({ kind: null });
  });
});

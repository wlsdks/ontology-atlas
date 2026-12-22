import { describe, expect, it } from 'vitest';

import { EMPTY_LOAD_HISTORY, withLoadSample } from '@/shared/lib/work-status/signals/load-history';
import type { TrailStep, WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';

import { FIXTURE_NOW_MS as NOW, sessionOf } from '../../model/monitor-fixture';
import type { HeldHand, MonitorSession } from '../../model/monitor-view';
import { minutesOf } from './timeline-minutes';
import { bandsOf, commandIn, commandOfHolders, commitsOf, failuresOf, stepsKnownFromMs, stepsOf, usesAt, usesOf } from './timeline-work';

const S = 1000;
const MIN = 60 * S;
const window = { fromMs: NOW - 15 * MIN, toMs: NOW };

let seq = 0;
const step = (line: string, fromAgoS: number, toAgoS: number | null, patch: Partial<TrailStep> = {}): TrailStep => ({
  seq: (seq += 1),
  tool: 'Bash',
  line: { words: line.split(' '), description: null, scriptLines: null, kind: /test|vitest/.test(line) ? 'test' : null },
  startedAtMs: NOW - fromAgoS * S,
  endedAtMs: toAgoS === null ? null : NOW - toAgoS * S,
  failed: false,
  files: [],
  ...patch,
});
const handsOf = (...all: [session: MonitorSession, steps: TrailStep[], knownAgoS?: number][]) =>
  new Map<string, HeldHand>(all.map(([{ agent }, steps, knownAgoS = 900]) => [`${agent.pid}:0`, { pid: agent.pid!, subagent: null, knownSinceMs: NOW - knownAgoS * S, steps }]));
const words = (each: { step: TrailStep } | null) => each?.step.line.words.join(' ') ?? null;

describe('commands', () => {
  const [one, two] = [sessionOf(1), sessionOf(2)];

  it('stand as bands from 30 s, the four longest by start, without those that only wait', () => {
    const steps = stepsOf([one, two], handsOf(
      [one, [step('cargo test', 500, 400), step('ls src', 300, 299), step('sleep 200', 300, 100), step('pnpm build', 90, 50), step('pnpm vitest', 40, null)]],
      [two, [step('pnpm lint', 700, 640), step('git clone', 800, 765), step('Read', 600, 400, { tool: 'Read' })]],
    ));
    expect(bandsOf(steps, window).map(words)).toEqual(['pnpm lint', 'cargo test', 'pnpm build', 'pnpm vitest']);
  });

  it('never say that the step a session asks about ran', () => {
    const asking = sessionOf(1, { ask: { kind: 'outside', sinceMs: NOW - 100 * S } as MonitorSession['agent']['ask'] });
    const steps = stepsOf([asking], handsOf([asking, [step('git push', 100, null)]]));
    expect(steps[0]!.asked).toBe(true);
    expect([bandsOf(steps, window), commandIn(steps, window)]).toEqual([[], null]);
  });

  it('are named by the largest holder that ran a test or build, else by what the largest ran', () => {
    const during = { fromMs: NOW - 5 * S, toMs: NOW };
    const holders = [{ session: two }, { session: one }];
    const hands = (second: string) => handsOf([one, [step('pnpm vitest', 40, null)]], [two, [step(second, 60, null)]]);
    expect(words(commandOfHolders(holders, stepsOf([one, two], hands('node serve.mjs')), during))).toBe('pnpm vitest');
    expect(words(commandOfHolders(holders, stepsOf([one, two], hands('cargo test')), during))).toBe('cargo test');
    expect(words(commandOfHolders([{ session: two }], stepsOf([one, two], hands('node serve.mjs')), during))).toBe('node serve.mjs');
    expect(commandOfHolders([], [], during)).toBeNull();
  });

  it('mark each failure when it ended', () => {
    const steps = stepsOf([one], handsOf([one, [step('pnpm vitest', 40, 30, { failed: true }), step('ls', 20, 19)]]));
    expect(failuresOf(steps, window)).toEqual([NOW - 30 * S]);
  });

  it('are known from the latest hand that is not read back to the start, and a new session has none missing', () => {
    expect(stepsKnownFromMs([one, two], handsOf([one, []], [two, [], 300]), window)).toBe(NOW - 300 * S);
    const fresh = sessionOf(2, { startedAtMs: NOW - 300 * S });
    expect(stepsKnownFromMs([one, fresh], handsOf([one, []], [fresh, [], 300]), window)).toBeNull();
  });
});

describe('commits', () => {
  const activity = (...agoS: number[]): WorktreeActivity => ({ stamp: '', commits: agoS.map(ago => ({ hash: `h${ago}`, subject: '', at: NOW / S - ago })), onBase: false, uncommitted: 0, latestFile: null, files: [], behind: 0, unpushed: 0, committedFiles: [], committedCount: 0 });
  const [one, two] = [sessionOf(1), sessionOf(2)];
  const read = new Map([['feat-sample-1', activity(300, 290, 100)], ['feat-sample-2', activity(300, 50, 2000)]]);

  it('stand together within 40 s, each once, for the whole computer', () => {
    expect(commitsOf({ sessions: [one, two], activity: read }, null, window)).toEqual([{ atMs: NOW - 300 * S, count: 2 }, { atMs: NOW - 100 * S, count: 1 }, { atMs: NOW - 50 * S, count: 1 }]);
    expect(commitsOf({ sessions: [], activity: new Map([['main', { ...activity(20), onBase: true }]]) }, null, window)).toEqual([]);
  });

  it('stand on a session only when it is alone in its worktree', () => {
    expect(commitsOf({ sessions: [one, two], activity: read }, two, window)).toEqual([{ atMs: NOW - 300 * S, count: 1 }, { atMs: NOW - 50 * S, count: 1 }]);
    const beside = sessionOf(3, { worktreeId: 'main', worktreeIds: ['main', 'feat-sample-2'] });
    expect(commitsOf({ sessions: [one, two, beside], activity: read }, two, window)).toEqual([]);
    const later = sessionOf(2, { startedAtMs: NOW - 60 * S });
    expect(commitsOf({ sessions: [one, later], activity: read }, later, window)).toEqual([{ atMs: NOW - 50 * S, count: 1 }]);
  });
});

describe('tool uses', () => {
  const uses = (...counts: [agoS: number, count: number][]) => counts.map(([ago, count]) => ({ atMs: NOW - ago * S, count }));
  it('stack by session in one bin, on a scale of tens over five', () => {
    const sessions = [sessionOf(1, { toolUsesPer20s: uses([40, 7], [20, 3]) }), sessionOf(2, { toolUsesPer20s: uses([40, 4], [2000, 90]) })];
    const { bins, top } = usesOf(sessions, window);
    expect([bins, top]).toEqual([[{ atMs: NOW - 40 * S, counts: [7, 4] }, { atMs: NOW - 20 * S, counts: [3, 0] }], 20]);
    expect([usesAt(bins, NOW - 21 * S), usesAt(bins, NOW - 60 * S)]).toEqual([11, 0]);
    expect(usesOf([], window)).toEqual({ bins: [], top: 5 });
  });
});

describe('the table', () => {
  it('gives each minute the values of its highest sample on the line, and says why one has none', () => {
    const session = sessionOf(1, { toolUsesPer20s: [{ atMs: NOW - 20 * S, count: 6 }] });
    const GB = 1024 ** 3;
    let history = EMPTY_LOAD_HISTORY;
    for (const [agoS, cores, gb] of [[50, 3, 31], [30, 16.2, 34.4], [0, 14.4, 33]] as const) {
      history = withLoadSample(history, { status: 'read', worktrees: {}, outside: [], sessions: { 301: { cpuCores: cores / 2, memoryBytes: gb * GB / 4, groups: [] } }, mac: { cpuCores: cores, coreCount: 18, memoryUsedBytes: gb * GB, memoryTotalBytes: 64 * GB, pressure: 'normal', gpuPercent: null } }, NOW - agoS * S);
    }
    const five = { fromMs: NOW - 5 * MIN, toMs: NOW };
    const steps = stepsOf([session], handsOf([session, [step('pnpm vitest', 30, 10)]]));
    const [newest, before, ...rest] = minutesOf(history, [session], null, steps, five);
    expect(newest).toMatchObject({ atMs: NOW, load: { cores: 16.2, gb: 34.4 }, toolUses: 6 });
    expect(words(newest!.command)).toBe('pnpm vitest');
    expect(before).toEqual({ atMs: NOW - MIN, load: null, why: 'before', toolUses: 0, command: null });
    expect(rest).toHaveLength(3);
    expect(minutesOf(history, [session], session, steps, five)[0]!.load).toEqual({ cores: 8.1, gb: 8.6 });
  });
});

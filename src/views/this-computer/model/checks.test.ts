import { describe, expect, it } from 'vitest';

import type { WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';
import type { EndedCheck, RunningCheck, SessionChecks, SessionFacts } from '@/widgets/work-monitor';
import { FIXTURE_NOW_MS as NOW, sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';

import { curvePaths } from './check-curve';
import { checkBoardOf, lastTimeOf, waitScale } from './checks';

const MIN = 60_000;
const ago = (min: number) => NOW - min * MIN;
const facts = (number: number, quietMin: number | null = null): SessionFacts => ({ session: sessionOf(number), uses: null, kinds: [], commands: [], quietSinceMs: quietMin === null ? null : ago(quietMin) });
const running = (patch: Partial<RunningCheck> = {}): RunningCheck => ({ key: 'run', kind: 'test', words: 'pnpm test:run', startedAtMs: ago(10), waitedFromMs: null, cameAtMs: null, isWaiting: false, cores: 1, memoryBytes: 1, idleFromMs: null, curve: [], processStartedAtMs: ago(10), ...patch });
const waiting = (min: number) => running({ isWaiting: true, waitedFromMs: ago(min), startedAtMs: ago(min) });
const ended = (patch: Partial<EndedCheck> = {}): EndedCheck => ({ key: 'end', kind: 'test', words: 'pnpm test:run', startedAtMs: ago(20), beganAtMs: ago(18), endedAtMs: ago(15), waitedMs: 2 * MIN, outcome: 'passed', ...patch });
const known = (patch: Partial<SessionChecks>): SessionChecks => ({ running: [], ended: [], handingOver: null, edits: new Map(), seenFromMs: ago(60), seenToMs: NOW, ...patch });
const boardOf = (all: [SessionFacts, SessionChecks?][], activity = new Map<string, WorktreeActivity>()) =>
  checkBoardOf(all.map(([of]) => of), new Map(all.flatMap(([of, checks]) => (checks ? [[of.session.key, checks] as const] : []))), activity, NOW);
const numbers = (rows: readonly { of: SessionFacts }[]) => rows.map(({ of }) => of.session.number);

describe('the board of checks', () => {
  it('puts who waited longest first, and each session in one place', () => {
    const board = boardOf([
      [facts(1), known({ running: [waiting(3)], ended: [ended()] })], [facts(2), known({ running: [waiting(41)] })], [facts(3), known({ running: [running({ cameAtMs: ago(6) })] })],
      [facts(4), known({ ended: [ended()], edits: new Map([['src/b.ts', ago(1)], ['src/a.ts', ago(2)]]) })], [facts(5), known({ ended: [ended()] })], [facts(6)],
    ]);
    expect([numbers(board.waiting), numbers(board.running), numbers(board.changed), numbers(board.same), board.none.map(({ session }) => session.number)]).toEqual([[2, 1], [3], [4], [5], [6]]);
    expect(board.changed[0]!.changed).toEqual(['src/b.ts', 'src/a.ts']);
    expect(board.heldFromMs).toBeNull();
  });

  it('says that the one in front may hang only while others wait, and else asks for a look at it', () => {
    const hangs = known({ running: [running({ cameAtMs: ago(20), idleFromMs: ago(11) })] });
    const held = boardOf([[facts(1), hangs], [facts(2), known({ running: [waiting(4)] })]]);
    expect([held.heldFromMs, numbers(held.running), held.look]).toEqual([ago(11), [1], []]);
    const alone = boardOf([[facts(1), hangs]]);
    expect([alone.heldFromMs, alone.running, alone.look.length]).toEqual([null, [], 1]);
  });

  it('says that the one in front works only where that was seen', () => {
    const waits: [SessionFacts, SessionChecks] = [facts(2), known({ running: [waiting(4)] })];
    const frontOf = (patch: Partial<RunningCheck>) => boardOf([[facts(1), known({ running: [running({ cameAtMs: ago(20), ...patch })] })], waits]).front;
    const seen = (min: number) => ({ idleFromMs: ago(1), curve: [{ atMs: ago(min), cores: 3 }] });
    expect([frontOf({}), frontOf({ idleFromMs: ago(1) }), frontOf(seen(2)), frontOf({ ...seen(8), idleFromMs: ago(2) }), frontOf({ cameAtMs: NOW, idleFromMs: NOW }), frontOf({ idleFromMs: ago(6) })]).toEqual(['works', 'rests', 'works', 'rests', 'works', 'held']);
    expect(boardOf([waits]).front).toBe('unknown');
  });

  it('keeps one that ended in its place until the next is seen to run, but not for long', () => {
    const left = running({ cameAtMs: ago(6) });
    const end = (min: number) => known({ handingOver: left, ended: [ended({ key: left.key, endedAtMs: ago(min) })] });
    const waits: [SessionFacts, SessionChecks] = [facts(2), known({ running: [waiting(4)] })];
    const board = boardOf([[facts(1), end(0.05)], waits]);
    expect([numbers(board.running), board.running[0]!.over?.check.outcome, board.same, board.front]).toEqual([[1], 'passed', [], 'works']);
    expect(numbers(boardOf([[facts(1), end(1)], waits]).same)).toEqual([1]);
    const next: [SessionFacts, SessionChecks] = [facts(3), known({ running: [running({ cameAtMs: NOW })] })];
    expect(numbers(boardOf([[facts(1), end(0.05)], waits, next]).running)).toEqual([3]);
  });

  it('asks for a look at a failure its session rests on, and not while it works', () => {
    const failed = known({ ended: [ended({ outcome: 'failed' })] });
    expect(numbers(boardOf([[facts(1, 12), failed], [facts(2), failed]]).look)).toEqual([1]);
  });

  it('claims nothing of a time nobody saw, unless Git shows that nothing changed', () => {
    const of = facts(1);
    const missed = known({ ended: [ended()], seenFromMs: ago(5) });
    const git = (min: number) => new Map([[of.session.agent.worktreeId!, { whole: true, onBase: false, files: [{ path: 'a', changedAt: ago(min) / 1000, isNew: false }], commits: [] } as unknown as WorktreeActivity]]);
    expect(boardOf([[of, missed]]).none).toHaveLength(1);
    expect(boardOf([[of, missed]], git(30)).same).toHaveLength(1);
    expect(boardOf([[of, missed]], git(8)).none).toHaveLength(1);
  });

  it('compares with the last time the same command passed', () => {
    const checks = known({ ended: [ended({ key: 'a', outcome: 'failed' }), ended({ key: 'b', words: 'pnpm other' }), ended({ key: 'c', waitedMs: null }), ended({ key: 'd' })] });
    expect(lastTimeOf(running({ waitedFromMs: ago(5) }), checks)?.key).toBe('d');
    expect(lastTimeOf(running(), checks)?.key).toBe('c');
  });
});

it('has a scale that the longest waiting stays within', () => {
  for (const minutes of [1, 18, 19, 56, 57, 115, 116, 300]) expect(waitScale(minutes * MIN).span).toBeGreaterThan(minutes);
});

it('draws no line over a time that was not read', () => {
  const point = (min: number) => ({ atMs: ago(min), cores: 2 });
  const curve = [point(21), point(20), point(19.5), point(10), point(9.5), point(9)];
  const drawn = curvePaths(curve, { fromMs: ago(20), toMs: NOW }, 4);
  expect(drawn.stretches.map(({ line }) => line.split('L').length)).toEqual([2, 3]);
  expect(drawn.gaps.map(({ from, to }) => [Math.round(from * 10), Math.round(to * 10)])).toEqual([[25, 500], [550, 1000]]);
});

it('tells all of a check as not read until it was read twice', () => {
  expect(curvePaths([{ atMs: NOW, cores: 2 }], { fromMs: ago(6), toMs: NOW }, 4)).toEqual({ stretches: [], gaps: [{ from: 0, to: 100 }] });
  expect(curvePaths([], { fromMs: ago(0.5), toMs: NOW }, 4).gaps).toEqual([]);
});

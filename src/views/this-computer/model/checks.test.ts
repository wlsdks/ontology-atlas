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
const known = (patch: Partial<SessionChecks>): SessionChecks => ({ running: [], ended: [], edits: new Map(), seenFromMs: ago(60), seenToMs: NOW, ...patch });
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
    expect(lastTimeOf(running(), checks)?.key).toBe('d');
  });
});

it('has a scale that the longest waiting stays within', () => {
  for (const minutes of [1, 18, 19, 56, 57, 115, 116, 300]) expect(waitScale(minutes * MIN).span).toBeGreaterThan(minutes);
});

it('draws no line over a time that was not read', () => {
  const point = (min: number) => ({ atMs: ago(min), cores: 2 });
  const curve = [point(21), point(20), point(19.5), point(10), point(9.5), point(9)];
  expect(curvePaths(curve, { fromMs: ago(20), toMs: NOW }, 4).map(({ line }) => line.split('L').length)).toEqual([2, 3]);
});

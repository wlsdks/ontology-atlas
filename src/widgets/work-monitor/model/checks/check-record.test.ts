import { describe, expect, it } from 'vitest';

import type { HeldHand } from '@/shared/lib/work-status/signals/step-trail';
import type { CommandLoad, LoadRead, TrailStep, WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';

import { FIXTURE_NOW_MS as NOW, sessionOf } from '../monitor.fixture';
import { checksAfter, NO_CHECKS, withoutPrograms, type CheckRecord } from './check-record';
import { commandsOfSteps } from './command-of-step';

const MIN = 60_000;
const session = sessionOf(1);
const pid = session.agent.pid!;
const at = (min: number) => NOW + min * MIN;

const step = (from: number, to: number | null, patch: Partial<TrailStep> & { words?: string; kind?: TrailStep['line']['kind'] } = {}): TrailStep => {
  const { words = 'pnpm test:run', kind = 'test', ...rest } = patch;
  return { seq: 1, tool: 'Bash', line: { words: words.split(' '), description: null, scriptLines: null, kind }, startedAtMs: at(from), endedAtMs: to === null ? null : at(to), failed: false, behind: null, endIsProof: true, ...rest };
};
const edit = (min: number, file: string) => step(min, min, { tool: 'Edit', words: file, kind: null });
const command = (from: number, cpuCores: number | null, turn: CommandLoad['turn'] = null): CommandLoad => ({ startedAtMs: at(from), cpuCores, memoryBytes: 1, turn });
const waits = (from: number, came: number | null = null): CommandLoad['turn'] => ({ waitedFromMs: at(from), cameAtMs: came === null ? null : at(came) });

/** One more reading `min` minutes from the start; `commands` absent: the programs were not read. */
function read(before: CheckRecord, min: number, steps: TrailStep[], commands?: CommandLoad[], activity?: Partial<WorktreeActivity>, knownSince = 0): CheckRecord {
  const hand: HeldHand = { pid, subagent: null, knownSinceMs: at(knownSince), steps };
  const load = { status: 'read', sessions: { [pid]: { cpuCores: 1, memoryBytes: 1, groups: [], commands: commands ?? [] } } } as unknown as LoadRead;
  return checksAfter(before, {
    sessions: [session], hands: new Map([[`${pid}:0`, hand]]), worktrees: [],
    activity: new Map(activity && session.agent.worktreeId ? [[session.agent.worktreeId, { files: [], commits: [], whole: true, ...activity } as unknown as WorktreeActivity]] : []),
    sample: commands ? { read: load, atMs: at(min) } : null, nowMs: at(min),
  });
}
const of = (record: CheckRecord) => record.get(session.key)!;

describe('the process of a step', () => {
  it('is the one that began after it, where a person allowed the later one late', () => {
    const steps = [{ key: 'first', startedAtMs: 0, overAtMs: null }, { key: 'second', startedAtMs: 60_000, overAtMs: null }];
    const found = commandsOfSteps(steps, [command(0, 1), command(0, 2)].map((each, index) => ({ ...each, startedAtMs: [1_000, 90_000][index]! })));
    expect([found.get('first')?.cpuCores, found.get('second')?.cpuCores]).toEqual([1, 2]);
  });

  it('is none for a step that was over before it began', () => {
    expect(commandsOfSteps([{ key: 'over', startedAtMs: 0, overAtMs: 1_000 }], [{ ...command(0, 1), startedAtMs: 50_000 }]).size).toBe(0);
  });
});

describe('the checks of a session', () => {
  it('wait, get their turn, and end with how long each part took', () => {
    expect(of(read(NO_CHECKS, 0.01, [step(0, null)], [command(0, 0, waits(0))])).running[0]!.isWaiting).toBe(true);
    const waiting = read(NO_CHECKS, 5, [step(0, null)], [command(0, 0, waits(0))]);
    expect(of(waiting).running[0]).toMatchObject({ isWaiting: true, idleFromMs: null, curve: [] });
    const running = read(waiting, 7, [step(0, null)], [command(0, 6, waits(0, 6))]);
    expect(of(running).running[0]).toMatchObject({ isWaiting: false, cores: 6, curve: [{ atMs: at(7), cores: 6 }] });
    expect(of(read(running, 10, [step(0, 9)], [])).ended).toMatchObject([{ outcome: 'passed', waitedMs: 6 * MIN, beganAtMs: at(6), endedAtMs: at(9) }]);
  });

  it('keep how the last one ran that had a turn to give on', () => {
    const running = read(NO_CHECKS, 7, [step(0, null)], [command(0, 6, waits(0, 6))]);
    const over = read(running, 8, [step(0, 7)], []);
    expect(of(over)).toMatchObject({ running: [], handingOver: { cameAtMs: at(6), cores: 6 } });
    expect(of(read(over, 9, [step(0, 7), step(8, 8.5, { words: 'pnpm lint', kind: 'lint' })], [])).handingOver).toBeNull();
  });

  it('end with their process, and how is told once the step says it', () => {
    const running = read(NO_CHECKS, 7, [step(0, null)], [command(0, 6, waits(0, 6))]);
    const gone = read(running, 8, [step(0, null)], []);
    expect(of(gone)).toMatchObject({ running: [], ended: [{ outcome: 'ended', endedAtMs: at(8) }], handingOver: { cores: 6 } });
    const still = read(gone, 8.1, [step(0, null)], []);
    expect(of(still)).toMatchObject({ running: [], ended: [{ outcome: 'ended' }] });
    expect(of(read(still, 8.2, [step(0, 7.9, { failed: true })], [])).ended).toMatchObject([{ outcome: 'failed', waitedMs: 6 * MIN, endedAtMs: at(7.9) }]);
  });

  it('are said to wait by nobody once the programs are read no more', () => {
    const waiting = read(NO_CHECKS, 5, [step(0, null)], [command(0, 0, waits(0))]);
    expect(of(withoutPrograms(waiting)).running[0]).toMatchObject({ isWaiting: false, waitedFromMs: null, cores: null });
  });

  it('are told of once it is known whether they run or wait, or after ten seconds', () => {
    const sampledBefore = (min: number) => checksAfter(NO_CHECKS, {
      sessions: [session], hands: new Map([[`${pid}:0`, { pid, subagent: null, knownSinceMs: at(0), steps: [step(0, null)] }]]), worktrees: [], activity: new Map(),
      sample: { read: { status: 'read', sessions: { [pid]: { cpuCores: 1, memoryBytes: 1, groups: [], commands: [] } } } as unknown as LoadRead, atMs: at(-0.05) }, nowMs: at(min),
    });
    expect([of(sampledBefore(0.05)).running.length, of(sampledBefore(0.2)).running.length, of(read(NO_CHECKS, 0.05, [step(0, null)])).running.length]).toEqual([0, 1, 1]);
  });

  it('do not say how long they waited where nobody saw them run', () => {
    expect(of(read(NO_CHECKS, 10, [step(0, 9)], [])).ended[0]).toMatchObject({ waitedMs: null, beganAtMs: at(0) });
  });

  it('go on waiting after their step is held no more, and end with their process', () => {
    const waiting = read(NO_CHECKS, 5, [step(0, null)], [command(0, 0, waits(0))]);
    const later = read(waiting, 20, [], [command(0, 0, waits(0))]);
    expect(of(later).running).toHaveLength(1);
    expect(of(read(later, 21, [])).running).toHaveLength(1);
    expect(of(read(later, 22, [], []))).toMatchObject({ running: [], ended: [{ outcome: 'ended' }] });
  });

  it('pass only where the end proves it', () => {
    const outcome = (patch: Partial<TrailStep>) => of(read(NO_CHECKS, 2, [step(0, 1, patch)])).ended[0]!.outcome;
    expect([outcome({}), outcome({ endIsProof: false }), outcome({ failed: true })]).toEqual(['passed', 'ended', 'failed']);
  });

  it('are idle from the first reading without CPU, and anew after a time nobody read', () => {
    const first = read(NO_CHECKS, 1, [step(0, null)], [command(0, 0)]);
    const next = read(first, 1.5, [step(0, null)], [command(0, 0)]);
    expect(of(next).running[0]!.idleFromMs).toBe(at(1));
    expect(of(read(next, 30, [step(0, null)], [command(0, 0)])).running[0]!.idleFromMs).toBe(at(30));
    expect(of(read(next, 2, [step(0, null)], [command(0, 2)])).running[0]!.idleFromMs).toBeNull();
  });

  it('keep the files changed since the newest began, by the agent or as Git tells it after the end', () => {
    const git = { files: [{ path: 'own-output.json', changedAt: at(1) / 1000, isNew: false }, { path: 'src/c.ts', changedAt: at(6) / 1000, isNew: false }] };
    const steps = [edit(-1, 'src/before.ts'), step(0, 3), edit(4, 'src/a.ts'), edit(5, '/elsewhere/b.ts')];
    const after = read(NO_CHECKS, 7, steps, [], git);
    expect([...of(after).edits.keys()]).toEqual(['src/c.ts', 'src/a.ts']);
    const again = read(after, 30, [step(28, 29)], []);
    expect(of(again).edits.size).toBe(0);
  });

  it('say from when everything was seen, which a gap moves', () => {
    const first = read(NO_CHECKS, 1, [step(0, 1)]);
    expect(of(read(first, 20, [], undefined, undefined, 1)).seenFromMs).toBe(at(0));
    expect(of(read(first, 20, [], undefined, undefined, 15)).seenFromMs).toBe(at(15));
  });
});

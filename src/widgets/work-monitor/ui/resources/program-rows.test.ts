import { describe, expect, it } from 'vitest';

import type { OutsideProgram } from '@/shared/lib/work-status/tauri-work-status';

import { sessionOf } from '../../model/monitor.fixture';
import { elsewhereRowsOf, outsideRowsOf, programKindsOf, sessionProgramsOf } from './program-rows';
import { GB, group, holds, sampleOf } from './resources.fixture';

const [one, two, three] = [sessionOf(1), sessionOf(2), sessionOf(3)];
const numbers = (sessions: { number: number }[]) => sessions.map(session => session.number);

describe('session rows', () => {
  it('fold two or more sessions that hold next to nothing, and never one that was not read', () => {
    const sample = sampleOf({ sessions: { 301: holds(0.05, 0.02), 302: holds(0, 0.05) } });
    const { rows, small } = sessionProgramsOf(sample, [one, two, three]);
    expect(numbers(rows.map(row => row.session))).toEqual([3]);
    expect(rows[0]!.load).toBeNull();
    expect(numbers(small)).toEqual([1, 2]);
  });

  it('keep a single small session as its own row', () => {
    const { rows, small } = sessionProgramsOf(sampleOf({ sessions: { 301: holds(0, 0.02), 302: holds(1, 2) } }), [one, two]);
    expect(numbers(rows.map(row => row.session))).toEqual([1, 2]);
    expect(small).toEqual([]);
  });
});

describe('the kinds of a session', () => {
  const groups = [group('git', 60, 0.05, 0), group('node', 15, 1.9, 0.2), group('rust', 9, 1.2, 3), group('agent', 1, 0.3, 0.01)];

  it('stand by cores, then by memory', () => {
    expect(programKindsOf(groups, 3).map(each => each.tool)).toEqual(['rust', 'node', 'agent']);
    expect(programKindsOf(groups, 1).map(each => each.tool)).toEqual(['rust']);
  });

  it('leave out what is too small to say', () => {
    expect(programKindsOf([groups[0]!], 3)).toEqual([]);
  });
});

describe('outside sessions', () => {
  const program = (name: string, gb: number, cpuCores: number | null): OutsideProgram => ({ name, app: null, plain: null, count: 1, memoryBytes: gb * GB, cpuCores });
  const sample = sampleOf({
    sessions: { 301: holds(0.5, 2) },
    outsidePrograms: { programs: [program('Sample A', 3, 0.4), program('Sample B', 1, 0.2), program('Sample C', 0.5, 0.1)], rest: null, agents: [] },
  });

  it('every row together with the sessions is the figure of the computer', () => {
    const { named, more, system } = outsideRowsOf(sample, [one], 1);
    expect(named!.map(row => row.name)).toEqual(['Sample A']);
    expect(more).toMatchObject({ count: 2, gb: 1.5 });
    expect(more!.cores).toBeCloseTo(0.3);
    expect(system!.cores).toBeCloseTo(2 - 0.5 - 0.4 - 0.3);
    expect(system!.gb).toBeCloseTo(10 - 2 - 3 - 1.5);
  });

  it('names a program that holds many cores and little memory', () => {
    const programs = [program('Sample A', 3, 0), program('Sample B', 1, 0), program('Compiler', 0.1, 8)];
    const { named, more } = outsideRowsOf(sampleOf({ outsidePrograms: { programs, rest: null, agents: [] } }), [], 2);
    expect(named!.map(row => row.name), 'largest memory first').toEqual(['Sample A', 'Compiler']);
    expect(more).toMatchObject({ count: 1, cores: 0 });
  });

  it('puts what Rust did not name with the other programs, and none of it with macOS', () => {
    const rest = { programs: 4, count: 60, cpuCores: 0.2, memoryBytes: 2 * GB };
    const { more, system } = outsideRowsOf(sampleOf({ outsidePrograms: { ...sample.outsidePrograms!, rest } }), [], 1);
    expect(more).toMatchObject({ count: 6, gb: 3.5 });
    expect(system!.gb).toBeCloseTo(10 - 3 - 3.5);
  });

  it('what is left is never below nothing, and unread cores stay unread', () => {
    const over = { ...sample, sessions: { 301: holds(5, 20) } };
    expect(outsideRowsOf(over, [one], 5).system).toEqual({ cores: 0, gb: 0 });
    const unread = sampleOf({ outsidePrograms: { programs: [program('Sample A', 1, null), program('Sample B', 1, null)], rest: null, agents: [] } });
    expect(outsideRowsOf(unread, [], 1).more!.cores).toBeNull();
  });

  it('puts what is left first once it holds more than all the others, by cores or by memory', () => {
    const outside = (cores: number, gb: number) => outsideRowsOf(sampleOf({ outsidePrograms: { programs: [program('Sample A', gb, cores)], rest: null, agents: [] } }), [], 5);
    expect([outside(1.2, 6), outside(0.2, 6), outside(1.2, 1)].map(({ isSystemLargest }) => isSystemLargest)).toEqual([false, true, true]);
  });

  it('counts the agents of other folders apart from what no name covers', () => {
    const agent = (folder: string, gb: number, cpuCores: number) => ({ tool: 'codex' as const, folder: [folder], load: { memoryBytes: gb * GB, cpuCores, groups: [] } });
    const agents = [agent('shop', 2, 0.5), agent('blog', 1, 0.25), agent('wiki', 0.5, 0.25)];
    const withAgents = sampleOf({ outsidePrograms: { programs: [program('Sample A', 3, 0.4)], rest: null, agents } });
    expect(outsideRowsOf(withAgents, [], 5).system!.gb).toBeCloseTo(10 - 3 - 3.5);
    const { named, more } = elsewhereRowsOf(withAgents, 1);
    expect(named.map(each => each.folder)).toEqual([['shop']]);
    expect(more).toEqual({ count: 2, cores: 0.5, gb: 1.5 });
    expect(elsewhereRowsOf(sampleOf({ outsidePrograms: null }), 5)).toEqual({ named: [], more: null });
  });

  it('names nothing when the programs were not read', () => {
    expect(outsideRowsOf(sampleOf({ outsidePrograms: null }), [], 5)).toMatchObject({ named: null, more: null });
  });
});

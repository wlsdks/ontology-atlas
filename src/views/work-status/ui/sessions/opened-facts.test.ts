import { describe, expect, it } from 'vitest';

import type { TrailStep, WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';

import { sessionOf } from '../../model/monitor.fixture';
import type { StepTrailState } from '../../model/monitor-view';
import { firstFiles, heldInPlace, openedFiles, openedSteps } from './opened-facts';

const { agent } = sessionOf(1);
const pid = agent.pid!;
const home = agent.worktreeId!;

const step = (seq: number, startedAtMs: number, files: string[] = []): TrailStep => ({
  seq, tool: 'Bash', line: { words: ['cat'], description: null, scriptLines: null, kind: null }, startedAtMs, endedAtMs: startedAtMs + 1, failed: false,
  files: files.map(path => ({ worktreeId: home, path, act: 'read' })),
});
const trailOf = (...hands: { pid: number; subagent: number | null; steps: TrailStep[] }[]): StepTrailState => ({
  status: 'read', hands: new Map(hands.map(hand => [`${hand.pid}:${hand.subagent ?? 0}`, { ...hand, knownSinceMs: 0 }])),
});
const activityOf = (files: [string, number | null][], uncommitted = files.length) =>
  ({ uncommitted, files: files.map(([path, changedAt]) => ({ path, changedAt })) }) as WorktreeActivity;

describe('openedSteps', () => {
  it('joins the lead with its subagents, newest first, and leaves out another session', () => {
    const trail = trailOf({ pid, subagent: null, steps: [step(0, 10), step(1, 30)] }, { pid, subagent: 1, steps: [step(0, 20)] }, { pid: pid + 1, subagent: null, steps: [step(0, 40)] });
    expect(openedSteps(agent, trail).map(each => each.key)).toEqual(['0:1', '1:0', '0:0']);
  });

  it('keeps the steps and the read files of a session whose program ended', () => {
    const ended = { ...agent, pid: null };
    const trail = trailOf({ pid, subagent: null, steps: [step(0, 10, ['a.ts'])] });
    expect(openedSteps(ended, trail)).toHaveLength(1);
    expect(openedFiles(ended, null, trail).read.map(file => file.path)).toEqual(['a.ts']);
  });

  it('falls back to the steps the list carries while no trail is read', () => {
    const recent = [{ ...step(0, 10), line: { ...step(0, 10).line, full: 'cat' } }];
    expect(openedSteps({ key: agent.key, recent }, { status: 'pending', hands: new Map() })).toHaveLength(1);
  });
});

describe('openedFiles', () => {
  it('lists a file once, as not committed when it is, and dates a read one by when its newest step ended', () => {
    const files = openedFiles(agent, activityOf([['a.ts', 1], ['b.ts', 5]], 9), trailOf({ pid, subagent: null, steps: [step(0, 1000, ['a.ts', 'c.ts']), step(1, 3000, ['c.ts'])] }));
    expect(files.uncommitted.map(file => file.path)).toEqual(['b.ts', 'a.ts']);
    expect(files.uncommittedCount).toBe(9);
    expect(files.read).toEqual([{ key: `${home}:c.ts`, path: 'c.ts', uncommitted: false, atMs: 3001 }]);
  });

  it('shows five uncommitted and three read of many, and fills the room when one kind is short', () => {
    const many = (prefix: string, count: number) => Array.from({ length: count }, (_, index): [string, number] => [`${prefix}${index}`, count - index]);
    const all = openedFiles(agent, activityOf(many('u', 20)), trailOf({ pid, subagent: null, steps: [step(0, 9, many('r', 20).map(([path]) => path))] }));
    expect(firstFiles(all, 8).map(file => file.uncommitted)).toEqual([...Array(5).fill(true), ...Array(3).fill(false)]);
    const few = { ...all, uncommitted: all.uncommitted.slice(0, 1) };
    expect(firstFiles(few, 8)).toHaveLength(8);
    expect(firstFiles({ ...all, read: [] }, 8)).toHaveLength(8);
  });
});

describe('heldInPlace', () => {
  it('keeps the held entries and their order, with what is known of them now', () => {
    const held = [{ key: 'b', done: false }, { key: 'a', done: false }];
    expect(heldInPlace(held, [{ key: 'c', done: true }, { key: 'b', done: true }])).toEqual([{ key: 'b', done: true }, { key: 'a', done: false }]);
  });
});

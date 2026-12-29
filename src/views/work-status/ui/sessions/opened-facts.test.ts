import { describe, expect, it } from 'vitest';

import type { TrailStep, WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';

import type { StepTrailState } from '@/shared/lib/work-status/signals/step-trail';
import { sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';
import { heldInPlace, openedFiles, openedSteps } from './opened-facts';

const { agent } = sessionOf(1);
const pid = agent.pid!;

const step = (seq: number, startedAtMs: number): TrailStep => ({
  seq, tool: 'Bash', line: { words: ['cat'], description: null, scriptLines: null, kind: null }, startedAtMs, endedAtMs: startedAtMs + 1, failed: false,
});
const trailOf = (...hands: { pid: number; subagent: number | null; steps: TrailStep[] }[]): StepTrailState => ({
  status: 'read', hands: new Map(hands.map(hand => [`${hand.pid}:${hand.subagent ?? 0}`, { ...hand, knownSinceMs: 0 }])),
});

describe('openedSteps', () => {
  it('joins the lead with its subagents, newest first, and leaves out another session', () => {
    const trail = trailOf({ pid, subagent: null, steps: [step(0, 10), step(1, 30)] }, { pid, subagent: 1, steps: [step(0, 20)] }, { pid: pid + 1, subagent: null, steps: [step(0, 40)] });
    expect(openedSteps(agent, trail).map(each => each.key)).toEqual(['0:1', '1:0', '0:0']);
  });

  it('keeps the steps of a session whose program ended', () => {
    const ended = { ...agent, pid: null };
    expect(openedSteps(ended, trailOf({ pid, subagent: null, steps: [step(0, 10)] }))).toHaveLength(1);
  });

  it('falls back to the steps the list carries while no trail is read', () => {
    const recent = [{ ...step(0, 10), line: { ...step(0, 10).line, full: 'cat' } }];
    expect(openedSteps({ key: agent.key, recent }, { status: 'pending', hands: new Map() })).toHaveLength(1);
  });
});

describe('openedFiles', () => {
  it('lists the uncommitted files, the one written last first and one of no known time at the end', () => {
    const activity = { files: [['a.ts', null], ['b.ts', 1], ['c.ts', 5]].map(([path, changedAt]) => ({ path, changedAt })) } as WorktreeActivity;
    expect(openedFiles(agent, activity).map(({ path, atMs }) => [path, atMs])).toEqual([['c.ts', 5000], ['b.ts', 1000], ['a.ts', null]]);
  });
});

describe('heldInPlace', () => {
  it('keeps the held entries and their order, with what is known of them now', () => {
    const held = [{ key: 'b', done: false }, { key: 'a', done: false }];
    expect(heldInPlace(held, [{ key: 'c', done: true }, { key: 'b', done: true }])).toEqual([{ key: 'b', done: true }, { key: 'a', done: false }]);
  });
});

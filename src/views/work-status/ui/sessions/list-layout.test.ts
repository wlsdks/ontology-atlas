import { describe, expect, it } from 'vitest';

import type { RunningAgent, RunningSubagent } from '@/shared/lib/work-status/signals/running-board';

import { monitorOf, sessionOf } from '../../model/monitor-fixture';
import type { MonitorSession } from '../../model/monitor-view';
import { inOrderOf, listRowsOf, shownSubagents, undrawnWaits } from './list-layout';

const waiting = (number: number, sinceMs: number) =>
  sessionOf(number, { group: 'needsYou', state: 'waitingApproval', ask: { kind: 'outside', sinceMs } as RunningAgent['ask'] });
const board = (sessions: readonly MonitorSession[]) => ({
  ...monitorOf().board,
  groups: [...new Set(sessions.map(session => session.agent.group))].map(key => ({ key, agents: sessions.map(session => session.agent).filter(agent => agent.group === key) })),
});
const numbers = (rows: readonly { number: number }[]) => rows.map(row => row.number);

describe('listRowsOf', () => {
  it('puts the longest wait first, failed before quiet, and orders the rest by number', () => {
    const sessions = [
      sessionOf(1),
      waiting(2, 900),
      sessionOf(3, { group: 'trouble', state: 'quiet' }),
      sessionOf(4, { group: 'trouble', state: 'failed' }),
      waiting(5, 100),
      sessionOf(6, { group: 'idle', state: 'idle' }),
      sessionOf(7, { group: 'finished', state: 'finished' }),
      sessionOf(8),
    ];
    expect(numbers(listRowsOf(board(sessions.toReversed()), sessions))).toEqual([5, 2, 4, 3, 1, 8, 7, 6]);
  });

  it('keeps a held order when a row changes state', () => {
    const before = listRowsOf(board([sessionOf(1), sessionOf(2)]), [sessionOf(1), sessionOf(2)]);
    const after = [sessionOf(1), sessionOf(2, { group: 'trouble', state: 'failed' })];
    expect(numbers(listRowsOf(board(after), after))).toEqual([2, 1]);
    expect(numbers(inOrderOf(listRowsOf(board(after), after), before.map(row => row.key)))).toEqual([1, 2]);
  });
});

describe('undrawnWaits', () => {
  it('names a wait whose row still stands where it worked', () => {
    const held = [sessionOf(1), sessionOf(2)];
    expect(numbers(undrawnWaits([waiting(2, 5)], listRowsOf(board(held), held)))).toEqual([2]);
    const drawn = [sessionOf(1), waiting(2, 5)];
    expect(undrawnWaits([waiting(2, 5)], listRowsOf(board(drawn), drawn))).toEqual([]);
  });
});

describe('shownSubagents', () => {
  const subagent = (number: number, patch: Partial<RunningSubagent>) => ({ number, lifted: false, step: null, ...patch }) as RunningSubagent;

  it('keeps the quiet one and the running ones, in number order, and counts the rest', () => {
    const running = { step: { running: true } } as Partial<RunningSubagent>;
    const { shown, more } = shownSubagents([subagent(1, {}), subagent(2, running), subagent(3, {}), subagent(4, running), subagent(5, { lifted: true })], 3);
    expect(shown.map(each => each.number)).toEqual([2, 4, 5]);
    expect(more).toBe(2);
  });
});

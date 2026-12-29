import { describe, expect, it } from 'vitest';

import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';

import { monitorOf, sessionOf } from '../../model/monitor.fixture';
import type { MonitorSession } from '../../model/monitor-view';
import { listRowsOf } from './list-layout';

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
});

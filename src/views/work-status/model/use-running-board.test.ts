import { describe, expect, it } from 'vitest';

import type { RunningAgent, RunningBoard } from '@/shared/lib/work-status/signals/running-board';

import { heldBoardOf } from './use-running-board';

const agent = (key: string, state: RunningAgent['state'], words: string): RunningAgent => ({ key, group: 'working', state, name: words }) as unknown as RunningAgent;
const board = (...agents: RunningAgent[]): RunningBoard =>
  ({ groups: [{ key: 'working', agents }], counts: { agents: agents.length, subagents: 0, worktrees: 0 } }) as unknown as RunningBoard;
const rows = (shown: RunningBoard) => shown.groups[0]?.agents.map(row => row.name);

describe('heldBoardOf', () => {
  it('takes a row\u2019s fresh words, and keeps a row whose state changed as it was', () => {
    const held = board(agent('a', 'working', 'old a'), agent('b', 'working', 'old b'));
    expect(rows(heldBoardOf(held, board(agent('a', 'working', 'new a'), agent('b', 'asks', 'new b'))))).toEqual(['new a', 'old b']);
  });

  it('holds back a row that arrived, and keeps one that left, while the person is in the list', () => {
    const held = board(agent('a', 'working', 'a'), agent('b', 'working', 'b'));
    expect(rows(heldBoardOf(held, board(agent('c', 'working', 'c'), agent('a', 'working', 'a'))))).toEqual(['a', 'b']);
  });
});

import { describe, expect, it } from 'vitest';

import type { RunningAgent, RunningBoard } from '@/shared/lib/work-status/signals/running-board';

import { heldBoardOf } from './use-running-board';

function agent(key: string, lines: number, foldOpen: boolean | null, words: string): RunningAgent {
  return { key, group: 'working', lines, fold: foldOpen === null ? null : { open: foldOpen }, name: words } as unknown as RunningAgent;
}

function board(...agents: RunningAgent[]): RunningBoard {
  return { groups: [{ key: 'working', agents }], counts: { agents: agents.length, subagents: 0, worktrees: 0 } } as unknown as RunningBoard;
}

describe('heldBoardOf', () => {
  it('keeps a row whose line count changed on its own, so nothing moves under the pointer', () => {
    const held = board(agent('a', 2, null, 'old'));
    const shown = heldBoardOf(held, board(agent('a', 3, null, 'new')));
    expect(shown.groups[0]?.agents[0]).toBe(held.groups[0]?.agents[0]);
  });

  it('takes the fresh row when the person opened its fold, though its line count changed', () => {
    const held = board(agent('a', 3, false, 'closed'));
    const fresh = board(agent('a', 8, true, 'open'));
    expect(heldBoardOf(held, fresh).groups[0]?.agents[0]).toBe(fresh.groups[0]?.agents[0]);
  });

  it('holds back a row that arrived while the person is in the list', () => {
    const held = board(agent('a', 2, null, 'a'));
    const shown = heldBoardOf(held, board(agent('a', 2, null, 'a'), agent('b', 2, null, 'b')));
    expect(shown.groups[0]?.agents.map(row => row.key)).toEqual(['a']);
  });
});

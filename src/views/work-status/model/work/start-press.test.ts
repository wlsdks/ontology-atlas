import { describe, expect, it } from 'vitest';

import type { BranchChoice, BranchStand } from './branch-choices';
import { startPressOf, textWithoutAgent } from './start-press';

const on = (stand: BranchStand): BranchChoice => ({ reference: 'refs/heads/login', name: 'login', remote: null, subject: '', committedAtMs: null, apart: null, stand });

describe('what the button does', () => {
  it.each([
    ['a new branch', null, 'create', 'create'],
    ['a branch with no worktree', on({ is: 'free' }), 'create', 'create'],
    ['a free worktree', on({ is: 'worktree', folder: '/w' }), 'startHere', 'openTerminal'],
    ['a worktree with a task', on({ is: 'task', task: 'a', agent: 'rests' }), 'openTask', 'openTask'],
    ['a worktree another program works in', on({ is: 'outside', folder: '/w', worktree: 'w' }), 'showOutside', 'showOutside'],
  ] as const)('%s', (_, chosen, withAgent, withTerminal) => {
    expect(startPressOf(chosen, false).does).toBe(withAgent);
    expect(startPressOf(chosen, true).does).toBe(withTerminal);
  });

  it('says what becomes of the text only where no agent reads it', () => {
    expect(textWithoutAgent(null, false)).toBeNull();
    expect(textWithoutAgent(null, true)).toBe('names');
    expect(textWithoutAgent(on({ is: 'free' }), true)).toBe('unused');
  });
});

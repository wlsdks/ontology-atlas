import { expect, it } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { StartedTask, TaskTerminal } from '@/shared/lib/started-work/started-work-link';

import { canGoOn, plainTerminalsOf, stageTerminalOf } from './task-terminals';
import { claude, shell } from './work-desk.fixture';

it('leaves Continue to the stage where the agent ended, whatever plain terminal stands beside it', () => {
  const ended: StartedTask = { ...startedTask, canContinue: true, terminals: [{ ...claude, isRunning: false, agent: null }, shell] };
  expect(canGoOn(ended)).toBe(true);
  expect(canGoOn({ ...ended, terminals: [] })).toBe(true);
  expect(canGoOn({ ...ended, canContinue: false })).toBe(false);
});

it('stands the first terminal large where the person asked for a terminal alone, and goes on with no agent there', () => {
  const second: TaskTerminal = { ...shell, id: 's2' };
  const alone = { ...startedTask, isWithoutAgent: true, canContinue: true, terminals: [shell, second] };
  expect(stageTerminalOf(alone)).toBe(shell);
  expect(plainTerminalsOf(alone)).toEqual([second]);
  expect(canGoOn(alone)).toBe(false);
  expect(stageTerminalOf({ ...alone, isWithoutAgent: false })).toBeNull();
  expect(stageTerminalOf({ ...alone, terminals: [] })).toBeNull();
  // An agent opened there since has the place.
  expect(stageTerminalOf({ ...alone, terminals: [shell, claude] })).toBe(claude);
});

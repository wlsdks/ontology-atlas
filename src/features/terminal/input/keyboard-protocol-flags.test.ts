import { describe, expect, it } from 'vitest';

import {
  currentKeyboardFlags,
  keyboardFlagCommandOf,
  NO_KEYBOARD_FLAGS,
  reduceKeyboardFlags,
  shiftEnterBytes,
  type KeyboardFlagStacks,
} from './keyboard-protocol-flags';

function apply(stacks: KeyboardFlagStacks, screen: 'normal' | 'alternate', ...sequences: ['>' | '<' | '=', number[]][]) {
  return sequences.reduce((state, [prefix, params]) => reduceKeyboardFlags(state, screen, keyboardFlagCommandOf(prefix, params)), stacks);
}

describe('keyboard protocol flags', () => {
  it('pushes and pops flags, and an emptied stack means no flags', () => {
    const pushed = apply(NO_KEYBOARD_FLAGS, 'normal', ['>', [1]], ['>', [5]]);
    expect(currentKeyboardFlags(pushed, 'normal')).toBe(5);
    expect(currentKeyboardFlags(apply(pushed, 'normal', ['<', []]), 'normal')).toBe(1);
    expect(currentKeyboardFlags(apply(pushed, 'normal', ['<', [9]]), 'normal')).toBe(0);
  });

  it('changes the current entry by each set mode', () => {
    const base = apply(NO_KEYBOARD_FLAGS, 'normal', ['>', [1]]);
    expect(currentKeyboardFlags(apply(base, 'normal', ['=', [4]]), 'normal')).toBe(4);
    expect(currentKeyboardFlags(apply(base, 'normal', ['=', [4, 2]]), 'normal')).toBe(5);
    expect(currentKeyboardFlags(apply(base, 'normal', ['=', [1, 3]]), 'normal')).toBe(0);
  });

  it('keeps the main and alternate screens apart', () => {
    const stacks = apply(NO_KEYBOARD_FLAGS, 'alternate', ['>', [1]]);
    expect(currentKeyboardFlags(stacks, 'alternate')).toBe(1);
    expect(currentKeyboardFlags(stacks, 'normal')).toBe(0);
  });

  it('forgets every flag on a full reset', () => {
    const stacks = apply(NO_KEYBOARD_FLAGS, 'normal', ['>', [1]]);
    expect(reduceKeyboardFlags(stacks, 'normal', { type: 'reset' })).toEqual(NO_KEYBOARD_FLAGS);
  });
});

describe('shiftEnterBytes', () => {
  it.each([
    [0, '\x1b\r'],
    [4, '\x1b\r'],
    [1, '\x1b[13;2u'],
    [2, '\x1b[13;2u'],
    [1 | 4, '\x1b[13;2u'],
    [8, '\x1b[13;2u'],
  ])('with flags %i sends %j, never the carriage return Enter sends', (flags, bytes) => {
    expect(shiftEnterBytes(flags)).toBe(bytes);
  });
});

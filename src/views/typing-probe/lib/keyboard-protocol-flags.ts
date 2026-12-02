/**
 * The kitty keyboard protocol's progressive-enhancement flags, as a program sets them in its output:
 * `CSI > flags u` pushes, `CSI < n u` pops n entries, `CSI = flags ; mode u` changes the current entry.
 * The main and alternate screens keep separate stacks. The terminal library does not implement the
 * protocol, so the page keeps the flags it needs to choose the bytes of a key.
 */

export type Screen = 'normal' | 'alternate';

export type KeyboardFlagStacks = Readonly<Record<Screen, readonly number[]>>;

export type KeyboardFlagCommand =
  | { readonly type: 'push'; readonly flags: number }
  | { readonly type: 'pop'; readonly count: number }
  | { readonly type: 'set'; readonly flags: number; readonly mode: number }
  | { readonly type: 'reset' };

export const NO_KEYBOARD_FLAGS: KeyboardFlagStacks = { normal: [], alternate: [] };

/** The protocol leaves the depth to the terminal; past it the oldest entry is dropped. */
const STACK_DEPTH = 16;
const SET_ALL = 1;
const SET_BITS = 2;
const CLEAR_BITS = 3;

export function currentKeyboardFlags(stacks: KeyboardFlagStacks, screen: Screen): number {
  return stacks[screen].at(-1) ?? 0;
}

export function reduceKeyboardFlags(stacks: KeyboardFlagStacks, screen: Screen, command: KeyboardFlagCommand): KeyboardFlagStacks {
  if (command.type === 'reset') return NO_KEYBOARD_FLAGS;
  const stack = stacks[screen];
  let next: readonly number[];
  if (command.type === 'push') next = [...stack, command.flags].slice(-STACK_DEPTH);
  else if (command.type === 'pop') next = stack.slice(0, Math.max(0, stack.length - command.count));
  else {
    const current = stack.at(-1) ?? 0;
    const flags =
      command.mode === SET_BITS ? current | command.flags : command.mode === CLEAR_BITS ? current & ~command.flags : command.mode === SET_ALL ? command.flags : current;
    next = [...stack.slice(0, -1), flags];
  }
  return { ...stacks, [screen]: next };
}

/** The command a `CSI <prefix> … u` sequence carries; absent parameters take the protocol's defaults. */
export function keyboardFlagCommandOf(prefix: '>' | '<' | '=', params: readonly number[]): KeyboardFlagCommand {
  const [first = 0, second = 0] = params;
  if (prefix === '>') return { type: 'push', flags: first };
  if (prefix === '<') return { type: 'pop', count: first || 1 };
  return { type: 'set', flags: first, mode: second || SET_ALL };
}

/** Disambiguate (1), report event types (2) or report all keys (8) take Enter with a modifier out of legacy bytes. */
const NON_LEGACY_FLAGS = 1 | 2 | 8;
const SHIFT_ENTER_KITTY = '\x1b[13;2u';
/** Meta+Enter: the newline key Claude Code (Option+Enter) and Codex (Alt+Enter) read in a legacy terminal. */
const SHIFT_ENTER_LEGACY = '\x1b\r';

/** What Shift+Enter sends: a plain carriage return would submit, the same as Enter. */
export function shiftEnterBytes(flags: number): string {
  return flags & NON_LEGACY_FLAGS ? SHIFT_ENTER_KITTY : SHIFT_ENTER_LEGACY;
}

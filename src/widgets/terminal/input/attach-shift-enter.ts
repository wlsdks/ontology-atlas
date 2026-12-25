import type { IDisposable, Terminal } from '@xterm/xterm';

import { currentKeyboardFlags, keyboardFlagCommandOf, NO_KEYBOARD_FLAGS, reduceKeyboardFlags, shiftEnterBytes } from './keyboard-protocol-flags';
import { INPUT_METHOD_KEY_CODE } from './typed-text';

// Not `isImeComposing`: it also holds the first key within half a second of a composition, and here the
// typed-text rule has already kept the key that ended one.
function isShiftEnter(event: KeyboardEvent): boolean {
  return event.key === 'Enter' && event.keyCode !== INPUT_METHOD_KEY_CODE && event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey;
}

const KEYBOARD_FLAG_PREFIXES = ['>', '<', '='] as const;

export interface ShiftEnterRule extends IDisposable {
  /** The program reads modified keys itself: a full-screen one, or one that asked for the kitty protocol. */
  readsModifiers(): boolean;
}

/**
 * Shift+Enter sends a newline key the program can tell from Enter, through `shiftEnterBytes`. The program's
 * keyboard-protocol flags are read from its output with the library's parser hooks, so it is attached
 * before any output. Holds the terminal's one custom key handler, so it also leaves out what `isForTheApp`.
 */
export function attachShiftEnter(terminal: Terminal, isForTheApp: (event: KeyboardEvent) => boolean): ShiftEnterRule {
  let stacks = NO_KEYBOARD_FLAGS;
  const screen = () => terminal.buffer.active.type;
  const flagHandlers = KEYBOARD_FLAG_PREFIXES.map((prefix) =>
    terminal.parser.registerCsiHandler({ prefix, final: 'u' }, (params) => {
      const numbers = params.map((param) => (typeof param === 'number' ? param : (param[0] ?? 0)));
      stacks = reduceKeyboardFlags(stacks, screen(), keyboardFlagCommandOf(prefix, numbers));
      return true;
    }),
  );
  // A full reset (`ESC c`) also forgets the flags; returning false lets the library reset the rest.
  const fullReset = terminal.parser.registerEscHandler({ final: 'c' }, () => {
    stacks = reduceKeyboardFlags(stacks, screen(), { type: 'reset' });
    return false;
  });
  terminal.attachCustomKeyEventHandler((event) => {
    if (!isShiftEnter(event)) return !isForTheApp(event);
    if (event.type === 'keydown') {
      event.preventDefault();
      terminal.input(shiftEnterBytes(currentKeyboardFlags(stacks, screen())), true);
    }
    return false;
  });
  return {
    readsModifiers: () => screen() === 'alternate' || currentKeyboardFlags(stacks, screen()) !== 0,
    dispose() {
      for (const handler of flagHandlers) handler.dispose();
      fullReset.dispose();
    },
  };
}

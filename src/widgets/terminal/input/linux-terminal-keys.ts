import { keyActWithoutCommand, type ProgramKeys, type TerminalKey, type TerminalKeyAct } from './terminal-keys';

/**
 * The keys Linux terminals share. Control with a letter belongs to the program, so what is the terminal's own
 * has Shift beside it; Control+Shift+V is the web view's own paste.
 */
const WITH_CONTROL_AND_SHIFT: Readonly<Record<string, TerminalKeyAct>> = {
  KeyC: { type: 'copy' },
  KeyF: { type: 'find' },
  KeyK: { type: 'clear' },
  Semicolon: { type: 'leave' },
  Equal: { type: 'bigger' },
};

const WITH_CONTROL: Readonly<Record<string, TerminalKeyAct>> = {
  Equal: { type: 'bigger' },
  Minus: { type: 'smaller' },
  Digit0: { type: 'usual-size' },
};

const WITH_SHIFT: Readonly<Record<string, TerminalKeyAct>> = {
  Home: { type: 'scroll-top' },
  End: { type: 'scroll-bottom' },
};

/** What the key does in the terminal; null leaves it to the terminal library and the app. */
export function linuxKeyAct(key: TerminalKey, program: ProgramKeys): TerminalKeyAct | null {
  const { code, command, option, control, shift } = key;
  if (command) return null;
  if (control && !option) {
    const act = (shift ? WITH_CONTROL_AND_SHIFT : WITH_CONTROL)[code];
    if (act) return act;
  }
  if (shift && !control && !option && !program.readsModifiers && WITH_SHIFT[code]) return WITH_SHIFT[code];
  return keyActWithoutCommand(key, program);
}

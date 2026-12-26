/**
 * The editing keys a Mac has in every text field, for a terminal: Command moves and erases by line, Option by
 * word. A shell knows none of the Mac's keys but has its own control characters for the same acts, so each key
 * sends the one that does what the person expects.
 */

export type TerminalKey = {
  /** The physical key, so a shortcut works while the Korean source is on. */
  readonly code: string;
  /** What the key would type: Option with B, F or D types a sign on the U.S. and Korean layouts, a letter on others. */
  readonly character?: string;
  readonly command: boolean;
  readonly option: boolean;
  readonly control: boolean;
  readonly shift: boolean;
};

/** Whether the program reads modified keys itself: a full-screen program, or one that asked for the kitty protocol. */
export type ProgramKeys = {
  readonly readsModifiers: boolean;
  /** The program asked for the application form of the cursor keys, as vim and less do. */
  readonly applicationCursor?: boolean;
};

export type TerminalKeyAct =
  | { readonly type: 'send'; readonly text: string }
  | { readonly type: 'copy' | 'find' | 'leave' | 'clear' | 'scroll-top' | 'scroll-bottom' | 'page-up' | 'page-down' | 'bigger' | 'smaller' | 'usual-size' };

const send = (text: string): TerminalKeyAct => ({ type: 'send', text });

const LINE_START = '\x01';
const LINE_END = '\x05';
const WORD_BACK = '\x1bb';
const WORD_FORWARD = '\x1bf';

/** Option with a letter that every shell reads as a word command, by the sign macOS would type instead. */
const WORD_LETTERS: Readonly<Record<string, { sign: string; text: string }>> = {
  KeyB: { sign: '∫', text: WORD_BACK },
  KeyF: { sign: 'ƒ', text: WORD_FORWARD },
  KeyD: { sign: '∂', text: '\x1bd' },
};

const WITH_COMMAND: Readonly<Record<string, TerminalKeyAct>> = {
  ArrowLeft: send(LINE_START),
  ArrowRight: send(LINE_END),
  ArrowUp: { type: 'scroll-top' },
  ArrowDown: { type: 'scroll-bottom' },
  Home: { type: 'scroll-top' },
  End: { type: 'scroll-bottom' },
  PageUp: { type: 'page-up' },
  PageDown: { type: 'page-down' },
  Backspace: send('\x15'),
  Delete: send('\x0b'),
  KeyF: { type: 'find' },
  Semicolon: { type: 'leave' },
  KeyK: { type: 'clear' },
  KeyZ: send('\x1f'),
  Equal: { type: 'bigger' },
  Minus: { type: 'smaller' },
  Digit0: { type: 'usual-size' },
};

const WITH_OPTION: Readonly<Record<string, TerminalKeyAct>> = {
  ArrowLeft: send(WORD_BACK),
  ArrowRight: send(WORD_FORWARD),
  Backspace: send('\x1b\x7f'),
  Delete: send('\x1bd'),
};

const PLAIN_ARROWS: Readonly<Record<string, string>> = { ArrowUp: '\x1b[A', ArrowDown: '\x1b[B', ArrowRight: '\x1b[C', ArrowLeft: '\x1b[D' };

/** What the key does in the terminal; null leaves it to the terminal library and the app's menu. */
export function macKeyAct(key: TerminalKey, program: ProgramKeys): TerminalKeyAct | null {
  const { code, command, option, control, shift } = key;
  if (command) {
    if (option || control) return null;
    // vim reads Control-A as "add one to the number here", so a full-screen program gets its own Home and End.
    if (program.readsModifiers && !shift && code === 'ArrowLeft') return send(program.applicationCursor ? '\x1bOH' : '\x1b[H');
    if (program.readsModifiers && !shift && code === 'ArrowRight') return send(program.applicationCursor ? '\x1bOF' : '\x1b[F');
    // Shift belongs to "+" on the key that makes the text bigger; elsewhere it makes another command.
    return shift && code !== 'Equal' ? null : (WITH_COMMAND[code] ?? null);
  }
  return keyActWithoutCommand(key, program);
}

/** The keys that are the same on every system. */
export function keyActWithoutCommand({ code, character, option, control, shift }: TerminalKey, program: ProgramKeys): TerminalKeyAct | null {
  if (option && !control && !shift) {
    // vim reads Escape and d as "leave typing, start a delete", so this key stays the library's there.
    if (code === 'Delete' && program.readsModifiers) return null;
    if (WITH_OPTION[code]) return WITH_OPTION[code];
    if (WORD_LETTERS[code] && character === WORD_LETTERS[code].sign) return send(WORD_LETTERS[code].text);
  }
  if (program.readsModifiers) return null;
  if (!option && !control && code === 'Home') return send(LINE_START);
  if (!option && !control && code === 'End') return send(LINE_END);
  // A shell prints the tail of an arrow it does not know, such as ";2D", into the line being typed.
  if (!(option || control || shift) || !PLAIN_ARROWS[code]) return null;
  if (control && code === 'ArrowLeft') return send(WORD_BACK);
  if (control && code === 'ArrowRight') return send(WORD_FORWARD);
  return send(PLAIN_ARROWS[code]);
}

/** Control with a letter while an input method has the keyboard, which the library would not see as that letter. */
export function controlCharacter(key: TerminalKey): string | null {
  const letter = /^Key([A-Z])$/.exec(key.code)?.[1];
  if (!letter || !key.control || key.command || key.option) return null;
  return String.fromCharCode(letter.charCodeAt(0) - 64);
}

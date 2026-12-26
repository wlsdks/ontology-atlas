import type { IDisposable, Terminal } from '@xterm/xterm';

const FLAG = /\p{Regional_Indicator}{2}/gu;

/** A flag is two characters of one cell each, which show as boxed letters unless they are drawn together. */
export function joinFlags(terminal: Terminal): IDisposable {
  const joiner = terminal.registerCharacterJoiner((text) => Array.from(text.matchAll(FLAG), ({ index, 0: flag }) => [index, index + flag.length]));
  return { dispose: () => terminal.deregisterCharacterJoiner(joiner) };
}

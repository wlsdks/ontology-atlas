import type { IDisposable, Terminal } from '@xterm/xterm';

import { isApplePlatform } from '@/shared/lib/keyboard/command-key';

import { copySelection } from './clipboard';
import { linuxKeyAct } from './linux-terminal-keys';
import { controlCharacter, macKeyAct, type TerminalKey, type TerminalKeyAct } from './terminal-keys';
import { openedParts } from './opened-parts';
import { INPUT_METHOD_KEY_CODE } from './typed-text';

export type TerminalKeyHandlers = {
  readsModifiers: () => boolean;
  find: () => void;
  leave: () => void;
  resizeText: (size: 'bigger' | 'smaller' | 'usual-size') => void;
};

function runAct(terminal: Terminal, act: TerminalKeyAct, handlers: TerminalKeyHandlers) {
  switch (act.type) {
    case 'send':
      return terminal.input(act.text, true);
    case 'copy':
      return copySelection(terminal);
    case 'find':
      return handlers.find();
    case 'leave':
      return handlers.leave();
    case 'clear':
      // A full-screen program draws its own rows; taking them away would only break its picture.
      return terminal.buffer.active.type === 'normal' ? terminal.clear() : undefined;
    case 'scroll-top':
      return terminal.scrollToTop();
    case 'scroll-bottom':
      return terminal.scrollToBottom();
    case 'page-up':
      return terminal.scrollPages(-1);
    case 'page-down':
      return terminal.scrollPages(1);
    default:
      return handlers.resizeText(act.type);
  }
}

/**
 * The editing keys of this system, through `macKeyAct` or `linuxKeyAct`. Attached after the typed-text rule on the same element, so
 * the syllable being typed is sent before the cursor moves or the word is erased.
 */
export function attachTerminalKeys(terminal: Terminal, handlers: TerminalKeyHandlers): IDisposable {
  const { root, textarea } = openedParts(terminal);
  const isApple = isApplePlatform();
  const keyAct = isApple ? macKeyAct : linuxKeyAct;
  function onKeyDown(event: KeyboardEvent) {
    if (event.target !== textarea) return;
    const key: TerminalKey = { code: event.code, character: event.key, command: event.metaKey, option: event.altKey, control: event.ctrlKey, shift: event.shiftKey };
    const typedByInputMethod = event.keyCode === INPUT_METHOD_KEY_CODE || event.key.charCodeAt(0) > 0x7f;
    // Elsewhere than on a Mac, Control with Shift is a key of the terminal or the app.
    const control = typedByInputMethod && (isApple || !event.shiftKey) ? controlCharacter(key) : null;
    const program = { readsModifiers: handlers.readsModifiers(), applicationCursor: terminal.modes.applicationCursorKeysMode };
    const act = control ? ({ type: 'send', text: control } as const) : keyAct(key, program);
    if (!act) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    runAct(terminal, act, handlers);
  }
  root.addEventListener('keydown', onKeyDown, true);
  return { dispose: () => root.removeEventListener('keydown', onKeyDown, true) };
}

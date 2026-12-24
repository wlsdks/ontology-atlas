import type { IDisposable, Terminal } from '@xterm/xterm';

import { controlCharacter, macKeyAct, type MacKey, type MacKeyAct } from './mac-terminal-keys';
import { openedParts } from './opened-parts';
import { INPUT_METHOD_KEY_CODE } from './typed-text';

export type MacKeyHandlers = {
  readsModifiers: () => boolean;
  find: () => void;
  leave: () => void;
  resizeText: (size: 'bigger' | 'smaller' | 'usual-size') => void;
};

function runAct(terminal: Terminal, act: MacKeyAct, handlers: MacKeyHandlers) {
  switch (act.type) {
    case 'send':
      return terminal.input(act.text, true);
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
 * The Mac's editing keys, through `macKeyAct`. Attached after the typed-text rule on the same element, so
 * the syllable being typed is sent before the cursor moves or the word is erased.
 */
export function attachMacKeys(terminal: Terminal, handlers: MacKeyHandlers): IDisposable {
  const { root, textarea } = openedParts(terminal);
  function onKeyDown(event: KeyboardEvent) {
    if (event.target !== textarea) return;
    const key: MacKey = { code: event.code, character: event.key, command: event.metaKey, option: event.altKey, control: event.ctrlKey, shift: event.shiftKey };
    const typedByInputMethod = event.keyCode === INPUT_METHOD_KEY_CODE || event.key.charCodeAt(0) > 0x7f;
    const control = typedByInputMethod ? controlCharacter(key) : null;
    const program = { readsModifiers: handlers.readsModifiers(), applicationCursor: terminal.modes.applicationCursorKeysMode };
    const act = control ? ({ type: 'send', text: control } as const) : macKeyAct(key, program);
    if (!act) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    runAct(terminal, act, handlers);
  }
  root.addEventListener('keydown', onKeyDown, true);
  return { dispose: () => root.removeEventListener('keydown', onKeyDown, true) };
}

import type { IDisposable, Terminal } from '@xterm/xterm';

import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';

import { isFocusOnlyPress } from './focus-click';
import { NO_HANGUL_HELD, reduceHangulInput, type HangulInputEvent } from './hangul-replacement-input';
import { currentKeyboardFlags, keyboardFlagCommandOf, NO_KEYBOARD_FLAGS, reduceKeyboardFlags, shiftEnterBytes } from './keyboard-protocol-flags';

function openedParts(terminal: Terminal): { root: HTMLElement; textarea: HTMLTextAreaElement } {
  const { element: root, textarea } = terminal;
  if (!root || !textarea) throw new Error('Open the terminal before attaching its input rules.');
  return { root, textarea };
}

function hangulEventOf(event: Event): HangulInputEvent | null {
  if (event instanceof InputEvent) {
    if (!event.data) return null;
    if (event.inputType === 'insertText') return { type: 'insert', text: event.data };
    if (event.inputType === 'insertReplacementText') return { type: 'replace', text: event.data };
    return null;
  }
  if (event instanceof KeyboardEvent) {
    return { type: 'key', keyCode: event.keyCode, key: event.key, modified: event.altKey || event.ctrlKey || event.metaKey || event.shiftKey };
  }
  if (event.type === 'compositionstart') return { type: 'composition-start' };
  if (event.type === 'compositionend') return { type: 'composition-end' };
  if (event.type === 'blur') return { type: 'blur' };
  return null;
}

const HANGUL_EVENT_TYPES = ['input', 'keydown', 'compositionstart', 'compositionend', 'blur'] as const;

/**
 * Korean typed in WebKit, through `reduceHangulInput`. Listens on the terminal's root in the capture phase,
 * so it decides before the library's own listeners on the textarea. The syllable still being typed shows at
 * the cursor in the library's composition style and is sent once, through `terminal.input`, when finished.
 */
export function attachHangulReplacementInput(terminal: Terminal): IDisposable {
  const { root, textarea } = openedParts(terminal);
  let state = NO_HANGUL_HELD;
  const preedit = document.createElement('div');
  preedit.className = 'composition-view';
  textarea.after(preedit);

  // The library keeps the textarea on the cursor cell, so the preedit takes the textarea's place.
  function placePreedit() {
    preedit.style.left = textarea.style.left;
    preedit.style.top = textarea.style.top;
    preedit.style.height = textarea.style.height;
    preedit.style.lineHeight = textarea.style.height;
    preedit.style.fontFamily = terminal.options.fontFamily ?? '';
    preedit.style.fontSize = `${terminal.options.fontSize}px`;
  }

  function showPreedit() {
    preedit.textContent = state.held;
    preedit.classList.toggle('active', state.held !== '');
    if (state.held) placePreedit();
  }

  function onEvent(event: Event) {
    if (!event.isTrusted || event.target !== textarea) return;
    const hangulEvent = hangulEventOf(event);
    if (!hangulEvent) return;
    const step = reduceHangulInput(state, hangulEvent);
    state = step.state;
    if (step.send) terminal.input(step.send, true);
    if (step.swallow) event.stopImmediatePropagation();
    showPreedit();
  }

  for (const type of HANGUL_EVENT_TYPES) root.addEventListener(type, onEvent, true);
  const cursorMove = terminal.onCursorMove(() => {
    if (state.held) placePreedit();
  });
  return {
    dispose() {
      for (const type of HANGUL_EVENT_TYPES) root.removeEventListener(type, onEvent, true);
      cursorMove.dispose();
      preedit.remove();
    },
  };
}

function isShiftEnter(event: KeyboardEvent): boolean {
  return event.key === 'Enter' && event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey && !isImeComposing(event);
}

const KEYBOARD_FLAG_PREFIXES = ['>', '<', '='] as const;

/**
 * Shift+Enter sends a newline key the program can tell from Enter, through `shiftEnterBytes`. The program's
 * keyboard-protocol flags are read from its output with the library's parser hooks. Holds the terminal's one
 * custom key handler.
 */
export function attachShiftEnterNewline(terminal: Terminal): IDisposable {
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
    if (!isShiftEnter(event)) return true;
    if (event.type === 'keydown') {
      event.preventDefault();
      terminal.input(shiftEnterBytes(currentKeyboardFlags(stacks, screen())), true);
    }
    return false;
  });
  return {
    dispose() {
      for (const handler of flagHandlers) handler.dispose();
      fullReset.dispose();
      terminal.attachCustomKeyEventHandler(() => true);
    },
  };
}

/** The library's own rule for a press that forces a selection instead of reporting. */
function forcesSelection(terminal: Terminal, event: MouseEvent): boolean {
  if (navigator.userAgent.includes('Mac')) return event.altKey && Boolean(terminal.options.macOptionClickForcesSelection);
  return event.shiftKey;
}

/**
 * The click that gives the terminal focus sends no mouse report, through `isFocusOnlyPress`. The library
 * reports the press from the root's `mousedown` and the release only for a press it saw, so taking the
 * press first in the capture phase, and focusing the terminal here, silences both.
 */
export function attachFocusClickGuard(terminal: Terminal): IDisposable {
  const { root, textarea } = openedParts(terminal);
  function onMouseDown(event: MouseEvent) {
    const press = {
      terminalFocused: document.hasFocus() && document.activeElement === textarea,
      mouseTracking: terminal.modes.mouseTrackingMode !== 'none',
      forcesSelection: forcesSelection(terminal, event),
    };
    if (!isFocusOnlyPress(press)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    terminal.focus();
  }
  root.addEventListener('mousedown', onMouseDown, true);
  return { dispose: () => root.removeEventListener('mousedown', onMouseDown, true) };
}

/** Every input rule the terminal needs in the desktop window, attached once the terminal is open. */
export function attachTerminalInput(terminal: Terminal): IDisposable {
  const rules = [attachHangulReplacementInput(terminal), attachShiftEnterNewline(terminal), attachFocusClickGuard(terminal)];
  return {
    dispose() {
      for (const rule of rules) rule.dispose();
    },
  };
}

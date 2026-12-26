import type { IDisposable, Terminal } from '@xterm/xterm';

import { openedParts } from './opened-parts';
import { NOTHING_TYPED, reduceTypedText, type TypedTextEvent } from './typed-text';

const EVENT_TYPES = ['input', 'keydown', 'keypress', 'compositionstart', 'compositionupdate', 'compositionend', 'blur'] as const;

function typedTextEventOf(event: Event): TypedTextEvent | null {
  if (event instanceof InputEvent) {
    if (!event.data) return null;
    if (event.inputType === 'insertText') return { type: 'insert', text: event.data };
    if (event.inputType === 'insertReplacementText') return { type: 'replace', text: event.data };
    return null;
  }
  if (event instanceof CompositionEvent) {
    if (event.type === 'compositionend') return { type: 'composition-end', text: event.data };
    // A start carries the selected text it replaces, which was never typed.
    return { type: 'composition-update', text: event.type === 'compositionstart' ? '' : event.data };
  }
  if (event instanceof KeyboardEvent) {
    if (event.type === 'keypress') return { type: 'key-press', key: event.key };
    return { type: 'key', keyCode: event.keyCode, key: event.key, modified: event.altKey || event.ctrlKey || event.metaKey || event.shiftKey };
  }
  return event.type === 'blur' ? { type: 'finish' } : null;
}

export interface TypedTextRule extends IDisposable {
  /** Sends the text still being written, for an act that comes with no key: a paste, a drop, a click. */
  finish(): void;
  /** Draws the text still being written again, in the terminal's present letters and size. */
  redraw(): void;
}

/**
 * Input-method text, through `reduceTypedText`. Listens on the terminal's root in the capture phase, so it
 * decides before the library's own listeners on the text field. The text being written shows at the cursor.
 */
export function attachTypedText(terminal: Terminal): TypedTextRule {
  const { root, textarea, screen } = openedParts(terminal);
  let state = NOTHING_TYPED;
  /** A letter the library has sent and left to reach the text field too: every key press, and in reader mode every key. */
  let sentByLibrary = '';
  const preview = document.createElement('div');
  preview.className = 'composition-view';
  textarea.after(preview);

  // The library keeps the text field on the cursor's cell. The candidate window stands at the field, so the
  // field takes the preview's place and width; near the right edge both move left to stay on the screen.
  function placePreview() {
    const { fontFamily = '', fontSize = 0 } = terminal.options;
    for (const element of [preview, textarea]) {
      element.style.fontFamily = fontFamily;
      element.style.fontSize = `${fontSize}px`;
    }
    preview.style.top = textarea.style.top;
    preview.style.height = textarea.style.height;
    preview.style.lineHeight = textarea.style.height;
    const cursorLeft = (terminal.buffer.active.cursorX * screen.clientWidth) / terminal.cols;
    const left = Math.max(0, Math.min(cursorLeft, screen.clientWidth - preview.offsetWidth));
    preview.style.left = `${left}px`;
    textarea.style.left = `${left}px`;
    if (state.composing) textarea.style.width = `${Math.max(preview.offsetWidth, 1)}px`;
  }

  function showPreview() {
    const wasShown = preview.classList.contains('active');
    if (state.held && !wasShown) terminal.scrollToBottom();
    preview.textContent = state.held;
    preview.classList.toggle('active', state.held !== '');
    if (state.held) placePreview();
  }

  function answer(typed: TypedTextEvent): boolean {
    const step = reduceTypedText(state, typed);
    state = step.state;
    // Only a key goes back to the end: a syllable sent because the person left, or clicked, moves no line.
    if (step.send) terminal.input(step.send, typed.type !== 'finish');
    showPreview();
    return step.swallow;
  }

  function onEvent(event: Event) {
    if (event.target !== textarea) return;
    const typed = typedTextEventOf(event);
    if (!typed) return;
    if (typed.type === 'insert' && typed.text === sentByLibrary) {
      sentByLibrary = '';
      return;
    }
    const swallowed = answer(typed);
    if (typed.type === 'key') sentByLibrary = !swallowed && terminal.options.screenReaderMode ? typed.key : '';
    if (typed.type === 'key-press' && !swallowed) sentByLibrary = typed.key;
    // The candidate window stands at the text's place in the field, so the field starts each text empty.
    if (typed.type === 'composition-end') textarea.value = '';
    if (swallowed) event.stopImmediatePropagation();
  }

  function finish() {
    if (!state.held) return;
    answer({ type: 'finish' });
    // With an empty field the input method starts anew instead of rewriting what was just sent.
    textarea.value = '';
  }

  for (const type of EVENT_TYPES) root.addEventListener(type, onEvent, true);
  root.addEventListener('mousedown', finish, true);
  function redraw() {
    if (state.held) placePreview();
  }
  const cursorMove = terminal.onCursorMove(redraw);
  return {
    finish,
    redraw,
    dispose() {
      for (const type of EVENT_TYPES) root.removeEventListener(type, onEvent, true);
      root.removeEventListener('mousedown', finish, true);
      cursorMove.dispose();
      preview.remove();
    },
  };
}

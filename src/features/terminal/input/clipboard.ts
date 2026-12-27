import type { IDisposable, Terminal } from '@xterm/xterm';

import { copyText } from '@/shared/lib/clipboard/copy-text';

import { openedParts } from './opened-parts';

/** Selecting everything takes the empty rows under the last line too; they never reach the clipboard. */
export function withoutTrailingBlankLines(text: string): string {
  return text.replace(/(?:[ \t]*\r?\n)+[ \t]*$/, '');
}

/**
 * Pasted text keeps its lines and tabs and loses every other control character, so it can neither press a
 * key nor end the bracketed paste that tells the program it was pasted.
 */
export function pastedText(text: string): string {
  return text.replace(/[^\P{Cc}\t\n\r]/gu, '');
}

/** Control-V: the program (Claude Code) reads the picture from the clipboard itself. */
const PASTE_KEY = '\x16';

export function holdsPictureOnly(data: DataTransfer): boolean {
  return !data.getData('text/plain') && Array.from(data.items).some(({ type }) => type.startsWith('image/'));
}

/** Where the web view has no copy key of its own, as on Linux. */
export function copySelection(terminal: Terminal) {
  const text = withoutTrailingBlankLines(terminal.getSelection());
  // Empty rows alone are nothing to copy, and would clear what is there.
  if (text) void copyText(text);
}

export function attachClipboard(terminal: Terminal, beforePaste: () => void): IDisposable {
  const { root } = openedParts(terminal);
  function onCopy(event: ClipboardEvent) {
    if (!event.clipboardData || !terminal.hasSelection()) return;
    event.clipboardData.setData('text/plain', withoutTrailingBlankLines(terminal.getSelection()));
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  function onPaste(event: ClipboardEvent) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.clipboardData) return;
    beforePaste();
    if (holdsPictureOnly(event.clipboardData)) return terminal.input(PASTE_KEY, true);
    const text = pastedText(event.clipboardData.getData('text/plain'));
    if (text) terminal.paste(text);
  }
  root.addEventListener('copy', onCopy, true);
  root.addEventListener('paste', onPaste, true);
  return {
    dispose() {
      root.removeEventListener('copy', onCopy, true);
      root.removeEventListener('paste', onPaste, true);
    },
  };
}

/**
 * Copies what the mouse selected as its button is let go, while `isOn`. A press that selected nothing, on the
 * scrollbar or beside the letters, leaves the clipboard alone, and so does a word that is only being looked for.
 */
export function attachCopyOnSelect(terminal: Terminal, isOn: () => boolean): IDisposable {
  const { screen } = openedParts(terminal);
  let isSelecting = false;
  function onMouseDown({ button }: MouseEvent) {
    isSelecting = button === 0;
  }
  // On the window, after the library's own answer on the document, which settles the selection.
  function onMouseUp() {
    if (isSelecting && isOn()) copySelection(terminal);
    isSelecting = false;
  }
  screen.addEventListener('mousedown', onMouseDown, true);
  window.addEventListener('mouseup', onMouseUp);
  return {
    dispose() {
      screen.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('mouseup', onMouseUp);
    },
  };
}

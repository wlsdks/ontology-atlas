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
  if (terminal.hasSelection()) void copyText(withoutTrailingBlankLines(terminal.getSelection()));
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

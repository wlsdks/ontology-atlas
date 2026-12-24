import type { ISearchOptions } from '@xterm/addon-search';
import type { Terminal } from '@xterm/xterm';

import { terminalTheme, terminalToken } from './colours';

/**
 * The words to look for. macOS writes Korean file names in separate letters, so a word that differs in
 * that form is looked for in both.
 */
export function findTerm(word: string): { term: string; regex: boolean } {
  const [whole, separate] = [word.normalize('NFC'), word.normalize('NFD')];
  if (whole === separate) return { term: word, regex: false };
  return { term: [whole, separate].map((form) => form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), regex: true };
}

export function findOptions(): ISearchOptions {
  return {
    decorations: {
      matchBackground: terminalToken('find'),
      activeMatchBackground: terminalToken('find-current'),
      matchOverviewRuler: terminalToken('find'),
      activeMatchColorOverviewRuler: terminalToken('find-current'),
    },
  };
}

/** The add-on selects the current match, and the selection is drawn over the match's own colour. */
export function colourCurrentMatch(terminal: Terminal): () => void {
  const current = terminalToken('find-current');
  terminal.options.theme = {
    ...terminalTheme(),
    selectionBackground: current,
    selectionInactiveBackground: current,
    selectionForeground: terminalToken('find-current-ink'),
  };
  return () => {
    terminal.options.theme = terminalTheme();
  };
}

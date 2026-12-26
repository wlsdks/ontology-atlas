import type { ISearchOptions } from '@xterm/addon-search';

import type { TerminalTheme } from './themes';

/**
 * The words to look for. macOS writes Korean file names in separate letters, so a word that differs in
 * that form is looked for in both.
 */
export function findTerm(word: string): { term: string; regex: boolean } {
  const [whole, separate] = [word.normalize('NFC'), word.normalize('NFD')];
  if (whole === separate) return { term: word, regex: false };
  return { term: [whole, separate].map((form) => form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), regex: true };
}

export function findOptions({ colours }: TerminalTheme): ISearchOptions {
  return {
    decorations: {
      matchBackground: colours.find,
      activeMatchBackground: colours.findCurrent,
      matchOverviewRuler: colours.find,
      activeMatchColorOverviewRuler: colours.findCurrent,
    },
  };
}

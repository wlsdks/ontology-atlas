import { SearchAddon } from '@xterm/addon-search';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslations } from 'use-intl';

import { holdsCommandKey } from '@/shared/lib/keyboard/command-key';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { CloseButton } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';

import type { OpenTerminal } from '../model/open-terminal';
import { findOptions, findTerm } from '../screen/find';
import type { TerminalTheme } from '../screen/themes';

/** With Command, or Control, by the physical key, so that they work while the Korean source is on. */
const AGAIN_KEYS = new Set(['KeyG']);

/** Finds a word in everything the terminal still holds. Enter goes to the one before, as the newest line is last. */
export function FindBar({ terminal, theme, onClose }: { terminal: OpenTerminal; theme: TerminalTheme; onClose: () => void }) {
  const t = useTranslations('terminal.find');
  const field = useRef<HTMLInputElement | null>(null);
  const searchRef = useRef<SearchAddon | null>(null);
  const [word, setWord] = useState('');
  const [found, setFound] = useState<{ at: number; of: number } | null>(null);

  useEffect(() => {
    const search = new SearchAddon();
    searchRef.current = search;
    terminal.library.loadAddon(search);
    const results = search.onDidChangeResults(({ resultIndex, resultCount }) => setFound({ at: resultIndex + 1, of: resultCount }));
    terminal.setFinding(true);
    field.current?.focus();
    return () => {
      results.dispose();
      search.clearDecorations();
      search.dispose();
      terminal.setFinding(false);
    };
  }, [terminal]);

  function change(next: string) {
    setWord(next);
    if (!next) {
      searchRef.current?.clearDecorations();
      terminal.library.clearSelection();
      return setFound(null);
    }
    const { term, regex } = findTerm(next);
    searchRef.current?.findPrevious(term, { ...findOptions(theme), regex, incremental: true });
  }

  function go(newer: boolean) {
    if (!word) return;
    const { term, regex } = findTerm(word);
    if (newer) searchRef.current?.findNext(term, { ...findOptions(theme), regex });
    else searchRef.current?.findPrevious(term, { ...findOptions(theme), regex });
  }

  function onKeyDown(event: KeyboardEvent) {
    if (isImeComposing(event)) return;
    const isAgain = holdsCommandKey(event) && AGAIN_KEYS.has(event.code);
    if (event.key !== 'Escape' && event.key !== 'Enter' && !isAgain) return;
    // Closing moves the focus while the key is still down; unstopped, the shell would get the Escape too.
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') onClose();
    else go(event.shiftKey);
  }

  return (
    <div
      role="search"
      className="absolute right-5 top-3 z-10 flex items-center gap-1 rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-panel)] p-1 pl-2 shadow-[var(--shadow-elevation-2)]"
    >
      <Input
        ref={field}
        aria-label={t('field')}
        frame="bare"
        placeholder={t('placeholder')}
        value={word}
        onChange={(event) => change(event.target.value)}
        onKeyDown={onKeyDown}
        className="w-52"
      />
      <span role="status" className="min-w-14 whitespace-nowrap text-right text-label tabular-nums text-[color:var(--color-text-tertiary)]">
        {found && word ? (found.of ? t('count', { at: found.at, of: found.of }) : t('none')) : ''}
      </span>
      <CloseButton label={t('close')} onClick={onClose} />
    </div>
  );
}

import { useEffect, useState } from 'react';

import { sourceUnits } from '@/shared/lib/library/source-units';
import { readTauriVaultBytes } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';

import { quoteInSource, type QuoteInSource } from '../lib/quote-in-source';

/** What the dialog draws: the text with the quote marked, or only the file's name. */
export type SourceQuoteState =
  | { phase: 'reading' }
  | ({ phase: 'text' } & QuoteInSource)
  | { phase: 'not-text' };

/**
 * Reads the one source a person opened from a quote, through the folder already granted, and
 * finds the quote in it. Nothing is kept once the dialog closes, and nothing leaves the computer.
 * A file with no text reader here (a PDF, an image) or one that cannot be read is `not-text`.
 */
export function useSourceQuote(rootPath: string | null, source: string, quote: string, open: boolean): SourceQuoteState {
  const wanted = open && rootPath ? `${rootPath}\u0000${source}\u0000${quote}` : null;
  const [read, setRead] = useState<{ key: string; state: SourceQuoteState } | null>(null);
  useEffect(() => {
    if (!wanted || !rootPath) return;
    let live = true;
    void readTauriVaultBytes(rootPath, source).then(
      (file) => {
        if (!live) return;
        const split = file ? sourceUnits(file.bytes, source) : null;
        const state: SourceQuoteState = split && split.units.length > 0 && split.format !== 'binary' && split.format !== 'pdf'
          ? { phase: 'text', ...quoteInSource(split.units, quote) }
          : { phase: 'not-text' };
        setRead({ key: wanted, state });
      },
      () => {
        if (live) setRead({ key: wanted, state: { phase: 'not-text' } });
      },
    );
    return () => {
      live = false;
    };
  }, [quote, rootPath, source, wanted]);
  if (!wanted) return { phase: 'not-text' };
  return read && read.key === wanted ? read.state : { phase: 'reading' };
}

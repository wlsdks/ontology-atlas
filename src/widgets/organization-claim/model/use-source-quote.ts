import { useEffect, useState } from 'react';

import { readSourceUnits } from '@/shared/lib/library/source-text-client';

import { drawnQuote, quoteInSource, type DrawnQuote } from '../lib/quote-in-source';

/** What the dialog draws: the text around the marked quote, or only the file's name. */
export type SourceQuoteState =
  | { phase: 'reading' }
  /** `stopped`: reading ended partway, so the text is of the part before that. */
  | ({ phase: 'text'; stopped: boolean } & DrawnQuote)
  | { phase: 'not-text' }
  /** `error` is the read's rejection; `useSourceFailureReason` says it in words. */
  | { phase: 'failed'; error: unknown };

/**
 * Reads the one source a person opened from a quote, inside the folder already granted, and
 * finds the quote in it. Nothing is kept once the dialog closes, and nothing leaves the computer.
 * A file with no text reader here (a PDF, an image) is `not-text`.
 */
export function useSourceQuote(rootPath: string | null, source: string, quote: string, open: boolean): SourceQuoteState {
  const wanted = open && rootPath ? `${rootPath}\u0000${source}\u0000${quote}` : null;
  const [read, setRead] = useState<{ key: string; state: SourceQuoteState } | null>(null);
  useEffect(() => {
    if (!wanted || !rootPath) return;
    let live = true;
    readSourceUnits(rootPath, source).then(
      ({ units, stopped }) => {
        if (live) setRead({ key: wanted, state: units.length > 0 ? { phase: 'text', stopped, ...drawnQuote(quoteInSource(units, quote)) } : { phase: 'not-text' } });
      },
      (error: unknown) => {
        if (live) setRead({ key: wanted, state: { phase: 'failed', error } });
      },
    );
    return () => {
      live = false;
    };
  }, [quote, rootPath, source, wanted]);
  if (!wanted) return { phase: 'not-text' };
  return read && read.key === wanted ? read.state : { phase: 'reading' };
}

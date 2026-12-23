import { useEffect, useState } from 'react';

import { readSourceUnits, type SourceUnits } from '@/shared/lib/library/source-text-client';

import { drawnQuote, quoteInSource, type DrawnQuote } from '../lib/quote-in-source';

/** What the dialog draws: the text around the marked quote, or why there is none. */
export type SourceQuoteState =
  /** Nothing is asked for: the dialog is closed, or no folder is open. */
  | { phase: 'closed' }
  | { phase: 'reading' }
  /** `stopped`: reading ended partway, so the text is of the part before that. */
  | ({ phase: 'text'; stopped: boolean } & DrawnQuote)
  /** The file gave no text; its format says whether one like it ever does. */
  | { phase: 'no-text'; format: SourceUnits['format']; stopped: boolean }
  /** `error` is the read's rejection; `useSourceFailureReason` says it in words. */
  | { phase: 'failed'; error: unknown };

/**
 * Reads the one source a person opened from a quote, inside the folder already granted, and
 * finds the quote in it. Nothing leaves the computer, and only the part drawn is kept.
 */
export function useSourceQuote(rootPath: string | null, source: string, quote: string, open: boolean): SourceQuoteState {
  const wanted = open && rootPath ? `${rootPath}\u0000${source}\u0000${quote}` : null;
  const [read, setRead] = useState<{ key: string; state: SourceQuoteState } | null>(null);
  useEffect(() => {
    if (!wanted || !rootPath) return;
    let live = true;
    readSourceUnits(rootPath, source).then(
      ({ units, format, stopped }) => {
        if (live) setRead({ key: wanted, state: units.length > 0 ? { phase: 'text', stopped, ...drawnQuote(quoteInSource(units, quote, format)) } : { phase: 'no-text', format, stopped } });
      },
      (error: unknown) => {
        if (live) setRead({ key: wanted, state: { phase: 'failed', error } });
      },
    );
    return () => {
      live = false;
    };
  }, [quote, rootPath, source, wanted]);
  if (!wanted) return { phase: 'closed' };
  return read && read.key === wanted ? read.state : { phase: 'reading' };
}

import { useEffect, useId, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useSourceName } from '@/shared/lib/organization/use-source-name';
import { useSourceFailureReason } from '@/shared/lib/library/use-source-failure-reason';
import { revealTauriVaultFile } from '@/shared/lib/vault-folder/native-vault/tauri-vault-location';
import { useRevealFailure } from '@/shared/lib/failures/reveal-failure';
import { useDelayedVisible } from '@/shared/lib/render-timing/use-presence';
import { CloseButton, controlClass, Dialog, DialogBody, useToast } from '@/shared/ui';

import type { DrawnQuote, SourceLine } from '../lib/quote-in-source';
import { useSourceQuote, type SourceQuoteState } from '../model/use-source-quote';
import { fileManager } from '@/shared/lib/desktop-shell/file-manager';

function Line({ line }: { line: SourceLine }) {
  if (!line.mark) return <p className="min-h-[1lh] whitespace-pre-wrap break-words">{line.text}</p>;
  const [from, to] = line.mark;
  return (
    <p data-testid="organization-source-quote-line" className="min-h-[1lh] whitespace-pre-wrap break-words text-[color:var(--color-text-primary)]">
      {line.text.slice(0, from)}
      <mark className="rounded-micro bg-[color:var(--color-indigo-line-a22)] text-[color:var(--color-search-mark-text)]">
        {line.text.slice(from, to)}
      </mark>
      {line.text.slice(to)}
    </p>
  );
}

/** The sentence for text that is not the whole file; null when all of it is shown. */
function partSentence({ stopped, found, shown, total }: DrawnQuote & { stopped: boolean }) {
  if (stopped) return 'sourceQuote.partRead';
  if (shown === total) return null;
  return found ? 'sourceQuote.partAround' : 'sourceQuote.partStart';
}

/** The one sentence that stands where the text would: it is being read, or why there is none. */
function useTextlessSentence(state: SourceQuoteState): string | null {
  const t = useTranslations('organization.sourceQuote');
  const tSource = useTranslations('library.source');
  const failureReason = useSourceFailureReason();
  const readingLong = useDelayedVisible(state.phase === 'reading');
  if (state.phase === 'reading') return readingLong ? tSource('passage.reading') : null;
  if (state.phase === 'failed') return failureReason(state.error) ?? tSource('passage.unreadableUnknown');
  if (state.phase !== 'no-text') return null;
  if (state.stopped) return t('partRead');
  if (state.format === 'pdf') return t('noTextPdf');
  return state.format === 'binary' ? t('noText') : tSource('outline.empty');
}

/**
 * A quote's source, opened where the person stands: the file's name, its text with the quote
 * marked and scrolled into view, and the file manager's reveal. Text that is not the whole file
 * says so, and how much of it is shown. A quote that is not in the text read is said first, since
 * the person came to check it, and only of the part read when that is not all. A file that is still being read, has no text here or could
 * not be read says that instead. Closing returns focus to the link that opened it.
 */
export function SourceQuoteDialog({ open, onClose, rootPath, source, quote }: {
  open: boolean;
  onClose: () => void;
  rootPath: string | null;
  source: string;
  quote: string;
}) {
  const t = useTranslations('organization');
  const toast = useToast();
  const name = useSourceName()(source);
  const revealFailure = useRevealFailure();
  const titleId = useId();
  const state = useSourceQuote(rootPath, source, quote, open);
  const textless = useTextlessSentence(state);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const shown = state.phase === 'text' ? state : null;
  const hasMark = shown?.found ?? false;
  const part = shown && partSentence(shown);
  const missing = shown && !shown.found && quote.trim() !== '' ? (shown.stopped ? 'sourceQuote.missingInPart' : 'sourceQuote.missing') : null;

  useEffect(() => {
    if (!open || !hasMark) return;
    const marked = bodyRef.current?.querySelector<HTMLElement>('mark');
    // Optional call: jsdom has no scroller.
    marked?.scrollIntoView?.({ block: 'center' });
  }, [hasMark, open, state.phase]);

  return (
    <Dialog open={open} onClose={onClose} size="lg" labelledBy={titleId} testId="organization-source-quote" className="flex flex-col gap-4">
      <div className="flex shrink-0 items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 id={titleId} data-testid="organization-source-quote-title" title={source} className={cn('break-words text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]', name.file && 'font-mono')}>
            {name.name}
          </h2>
          {rootPath ? (
            <button
              type="button"
              data-testid="organization-source-quote-reveal"
              onClick={() => void revealTauriVaultFile(rootPath, source).catch((error: unknown) => toast.show(revealFailure(error), 'error'))}
              className={cn(controlClass({ shape: 'link', size: 'md', tone: 'secondary', hoverInk: 'strong' }), 'self-start')}
            >
              {t('reveal', { fileManager: fileManager() })}
            </button>
          ) : null}
        </div>
        <CloseButton label={t('sourceQuote.close')} onClick={onClose} data-testid="organization-source-quote-close" className="-mr-1 -mt-1 flex-none" />
      </div>
      {missing ? (
        <p role="status" data-testid="organization-source-quote-missing" className="shrink-0 text-body leading-body text-[color:var(--color-status-warning)] [word-break:keep-all]">
          {t(missing)}
        </p>
      ) : null}
      {shown && part ? (
        <p data-testid="organization-source-quote-part" className="shrink-0 text-label leading-label text-[color:var(--color-text-tertiary)] [word-break:keep-all]">
          {t(part, { shown: shown.shown, total: shown.total })}
        </p>
      ) : null}
      {shown ? (
        <DialogBody>
          <div
            ref={bodyRef}
            data-testid="organization-source-quote-text"
            data-quote-found={hasMark || undefined}
            className="flex min-w-0 flex-col pb-2 text-body leading-body text-[color:var(--color-text-secondary)] [word-break:keep-all]"
          >
            {shown.lines.map((line, index) => <Line key={index} line={line} />)}
          </div>
        </DialogBody>
      ) : textless ? (
        <p role="status" data-testid="organization-source-quote-textless" className="text-body leading-body text-[color:var(--color-text-secondary)] [word-break:keep-all]">
          {textless}
        </p>
      ) : null}
    </Dialog>
  );
}

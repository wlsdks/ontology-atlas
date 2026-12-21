import { useEffect, useId, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useSourceFailureReason } from '@/shared/lib/library/use-source-failure-reason';
import { revealTauriVaultFile } from '@/shared/lib/vault-folder/native-vault/tauri-vault-location';
import { useRevealFailure } from '@/shared/lib/failures/reveal-failure';
import { CloseButton, controlClass, Dialog, DialogBody, useToast } from '@/shared/ui';

import type { SourceLine } from '../lib/quote-in-source';
import { useSourceQuote } from '../model/use-source-quote';
import { fileManager } from '@/shared/lib/desktop-shell/file-manager';

/** Lines drawn at most: a long file shows the stretch around the quote. */
const LINES_DRAWN = 800;
const LINES_BEFORE = 200;

const fileName = (path: string) => path.split('/').pop() ?? path;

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

/**
 * A quote's source, opened where the person stands: the file's name, its text with the quote
 * marked and scrolled into view, and the file manager's reveal. A file with no text here shows
 * its name and the reveal only, and one that could not be read says why when the reason is known. Closing returns focus to the link that opened it.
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
  const revealFailure = useRevealFailure();
  const titleId = useId();
  const state = useSourceQuote(rootPath, source, quote, open);
  const failureReason = useSourceFailureReason()(state.phase === 'failed' ? state.error : null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const shown = state.phase === 'text' ? state : null;
  const start = shown && shown.lines.length > LINES_DRAWN && shown.first !== null ? Math.max(0, shown.first - LINES_BEFORE) : 0;
  const lines = shown ? shown.lines.slice(start, start + LINES_DRAWN) : [];
  const hasMark = shown?.first !== null && shown?.first !== undefined;

  useEffect(() => {
    if (!open || !hasMark) return;
    const marked = bodyRef.current?.querySelector<HTMLElement>('mark');
    // Optional call: jsdom has no scroller.
    marked?.scrollIntoView?.({ block: 'center' });
  }, [hasMark, open, start, state.phase]);

  return (
    <Dialog open={open} onClose={onClose} size="lg" labelledBy={titleId} testId="organization-source-quote" className="flex flex-col gap-4">
      <div className="flex shrink-0 items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 id={titleId} data-testid="organization-source-quote-title" className="break-words font-mono text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
            {fileName(source)}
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
      {shown ? (
        <DialogBody>
          <div
            ref={bodyRef}
            data-testid="organization-source-quote-text"
            data-quote-found={hasMark || undefined}
            className="flex min-w-0 flex-col pb-2 text-body leading-body text-[color:var(--color-text-secondary)] [word-break:keep-all]"
          >
            {lines.map((line, index) => <Line key={start + index} line={line} />)}
          </div>
        </DialogBody>
      ) : failureReason ? (
        <p role="status" data-testid="organization-source-quote-failed" className="text-body leading-body text-[color:var(--color-text-secondary)] [word-break:keep-all]">
          {failureReason}
        </p>
      ) : null}
    </Dialog>
  );
}

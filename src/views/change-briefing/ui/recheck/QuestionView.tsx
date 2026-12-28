import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { OPENED_FROM_REVIEW, docsVaultAddress } from '@/entities/docs-vault';
import { topologyFocusAddress } from '@/entities/project';
import { cn } from '@/shared/lib/cn';
import { useIsCut } from '@/shared/lib/overlays/use-is-cut';
import { IconButton } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import type { RecheckRow } from '../../model/recheck';
import { useCitedLines } from '../../model/use-cited-code';
import type { RecheckBoard } from '../../model/use-recheck-board';
import { useRecheckLines } from '../../model/use-recheck-lines';
import type { ReviewQueue } from '../../model/use-review-queue';
import { AnswerColumn } from './AnswerColumn';
import { BESIDE_QUESTION } from './beside-question';
import { CitedEvidence, WhatChanged } from './CitedEvidence';
import { FOLDED_QUESTION } from './folded-question';
import { NewSinceCheck } from './NewSinceCheck';
import { useRowLine } from './recheck-copy';

/** Past this a description is a paragraph to read, not a headline. */
const HEADLINE_CHARS = 260;
const PLACE_LINK = controlClass({ shape: 'link', size: 'sm', tone: 'muted', hoverInk: 'strong' });

/** One description, asked about: what it says, the two answers, and the code it was written from then and now. */
export function QuestionView({ queue, board, children }: {
  queue: ReviewQueue;
  board: RecheckBoard;
  /** What the page says after the question; the answers of a narrow page still stand under it, on the page's foot. */
  children?: ReactNode;
}) {
  const t = useTranslations('changeBriefing.review');
  const reach = useTranslations('changeDigest.reach');
  const rowLine = useRowLine(board.areaOf);
  const row = queue.question!.row;
  const { code, isRead, isUnread } = useCitedLines(row.docSlug === null ? null : row);
  // The questions a press away are read ahead: a description that grew after it came would push the answers down.
  const beside = (step: 1 | -1) => queue.heap?.questions.at((queue.at + step) % queue.heap.questions.length)?.row ?? null;
  const [after, before] = [beside(1), beside(-1)];
  useCitedLines(after?.docSlug == null ? null : after);
  useCitedLines(before?.docSlug == null ? null : before);
  const changes = board.changesOf(row);
  const citesLines = (code?.places.length ?? 0) > 0;
  const { isRead: areFilesRead } = useRecheckLines(isRead && !citesLines ? changes : null);
  const isReading = !isRead || !areFilesRead;
  const says = row.reason === 'raised' ? (row.note ?? rowLine(row)) : (code?.says ?? row.summary ?? '');
  const area = board.areaOf(row);
  const { heap, at, move } = queue;
  const { key } = queue.question!;
  const said = useRef<HTMLQuoteElement>(null);
  /** The question whose description a narrow page shows whole. */
  const [wholeOf, setWholeOf] = useState<string | null>(null);
  const isWhole = wholeOf === key;
  const isCut = useIsCut(said, `${key}:${isWhole}:${says}`);
  const showWhole = useCallback(() => {
    setWholeOf(key);
    // The button leaves with the cut, so what it showed takes the focus.
    said.current?.focus({ preventScroll: true });
  }, [key]);
  return <article data-testid="review-question" data-reason={row.reason} data-heap={heap?.name} aria-busy={isReading} className={cn('flex flex-1 basis-0 flex-col gap-5', BESIDE_QUESTION.columns, FOLDED_QUESTION.column)}>
    <div className={cn('grid grid-cols-[minmax(0,1fr)_17rem] gap-x-10 @wide/page:grid-cols-[minmax(0,1fr)_19rem] @wide/page:gap-x-12 @max-fold/page:contents', BESIDE_QUESTION.wrapper)}>
      <div className={cn('min-w-0 @max-fold/page:contents', BESIDE_QUESTION.asks)}>
        <h2 data-testid="review-asked" className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere] [word-break:keep-all] @max-fold/page:pr-31">{t(questionOf(row), { concept: row.name })}</h2>
        {says ? <blockquote ref={said} tabIndex={-1} data-testid="review-says" className={cn('mt-2.5 outline-hidden max-w-[var(--measure-prose)] space-y-2 whitespace-pre-line text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]',
          says.length > HEADLINE_CHARS ? cn('line-clamp-[8] text-body-lg', isWhole ? '@max-fold/page:line-clamp-none' : '@max-fold/page:line-clamp-[13]') : 'text-display font-[var(--font-weight-signature)]')}>{says.replaceAll('\n\n', ' ')}</blockquote> : null}
        <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-label text-[color:var(--color-text-tertiary)] @max-fold/page:mb-5">
          {row.isNew ? <NewSinceCheck /> : null}
          {area ? <span>{area}</span> : null}
          {isCut && !isWhole ? <button type="button" data-testid="review-show-whole" onClick={showWhole} className={cn(PLACE_LINK, 'hidden @max-fold/page:inline-flex')}>{t('showWhole')}</button> : null}
          {row.docSlug !== null ? <Link {...docsVaultAddress({ slug: row.docSlug, via: OPENED_FROM_REVIEW })} aria-label={reach('openDocumentLabel', { concept: row.name })} className={PLACE_LINK}>{reach('openDocument')}</Link> : null}
          {row.nodeId !== null ? <Link {...topologyFocusAddress(row.nodeId)} aria-label={reach('showOnMapLabel', { concept: row.name })} className={PLACE_LINK}>{reach('showOnMap')}</Link> : null}
        </p>
        <WhatChanged key={queue.question!.key} row={row} board={board} code={code} isRead={isRead} isUnread={isUnread} />
      </div>
      <div className={cn('min-w-0 @max-fold/page:contents', BESIDE_QUESTION.answers)}>
        <div className={cn('mb-3 flex h-8 items-center justify-between text-body tabular-nums text-[color:var(--color-text-tertiary)]', FOLDED_QUESTION.position)}>
          <span data-testid="review-position">{heap ? `${at + 1} / ${heap.questions.length}` : ''}</span>
          {heap && heap.questions.length > 1 ? <span className="flex gap-1 @max-fold/page:gap-2">
            <IconButton label={t('previous')} data-testid="review-previous" onClick={() => move(-1)}><ChevronLeft size={ICON_SIZE.md} aria-hidden /></IconButton>
            <IconButton label={t('next')} data-testid="review-next" onClick={() => move(1)}><ChevronRight size={ICON_SIZE.md} aria-hidden /></IconButton>
          </span> : null}
        </div>
        <AnswerColumn question={queue.question!} heap={heap!} board={board} code={code} isReading={isReading} onSkip={heap && heap.questions.length > 1 ? () => move(1) : null} onUndone={queue.choose} />
      </div>
    </div>
    <CitedEvidence key={queue.question!.key} row={row} code={code} isRead={isRead} changes={changes} />
    {children ? <div className={cn(FOLDED_QUESTION.after, BESIDE_QUESTION.after)}>{children}</div> : null}
  </article>;
}

function questionOf(row: RecheckRow): 'asks' | 'asksRaised' | 'asksEdited' {
  if (row.reason === 'raised') return 'asksRaised';
  return row.reason === 'changed-since-review' ? 'asksEdited' : 'asks';
}

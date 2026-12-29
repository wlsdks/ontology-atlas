import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { OPENED_FROM_REVIEW } from '@/entities/docs-vault';
import type { CitedCode } from '@/shared/contract/document-recheck';
import { cn } from '@/shared/lib/cn';
import { ASKED_COLUMN, AskedDocument, useAskedDocument } from '@/widgets/docs-vault';
import type { RecheckBoard } from '../../model/use-recheck-board';
import { useRecheckLines } from '../../model/use-recheck-lines';
import type { ReviewQueue } from '../../model/use-review-queue';
import { AnswerColumn } from './AnswerColumn';
import { CitedEvidence, WhatChanged } from './CitedEvidence';
import { useCorrectedMarks } from './DocumentQuestion';
import { FOLDED_QUESTION } from './folded-question';
import { NewSinceCheck } from './NewSinceCheck';
import { questionOf } from './recheck-copy';

/** One description, asked about over the code it was written from, then and now; the document follows whole, to be judged beside it. */
export function CodeQuestion({ queue, board, code, isRead, isUnread, map, onRead }: { queue: ReviewQueue; board: RecheckBoard; code: CitedCode | null; isRead: boolean; isUnread: boolean; map: ReactNode; onRead: (slug: string) => void }) {
  const t = useTranslations('changeBriefing.review');
  const question = queue.question!;
  const { key, row } = question;
  const doc = useAskedDocument(row.docSlug);
  const changes = board.changesOf(row);
  const citesLines = (code?.places.length ?? 0) > 0;
  const { isRead: areFilesRead } = useRecheckLines(isRead && !citesLines ? changes : null);
  const isReading = !isRead || !areFilesRead;
  const marks = useCorrectedMarks(row.docSlug);
  const next = queue.beside(1);
  /** What a document the folder no longer holds said. */
  const says = doc === null ? (code?.says ?? row.summary) : null;
  return <div data-testid="review-asks" aria-busy={isReading} className="@container/code flex min-h-full flex-col">
    <div className={cn('flex min-w-0 flex-1 flex-col gap-5 pt-6 pr-8 pl-14 @max-[44rem]/code:px-6', FOLDED_QUESTION.column)}>
      <div className={cn('grid grid-cols-[minmax(0,1fr)_17rem] gap-x-10 @min-[64rem]/code:grid-cols-[minmax(0,1fr)_28rem] @min-[64rem]/code:gap-x-12', FOLDED_QUESTION.wrapper)}>
        <div className={cn('min-w-0', FOLDED_QUESTION.wrapper)}>
          <h3 data-asked tabIndex={-1} data-testid="review-asked" className="text-question font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] outline-hidden [overflow-wrap:anywhere] [word-break:keep-all] @max-[44rem]/code:mb-5">{t(questionOf(row), { concept: row.name })}</h3>
          {says ? <p data-testid="review-says" className="mt-2 max-w-[var(--measure-prose)] whitespace-pre-line text-body-lg text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere] @max-[44rem]/code:mt-0 @max-[44rem]/code:mb-5">{says}</p> : null}
          {row.isNew ? <p className="mt-2 text-label text-[color:var(--color-text-tertiary)] @max-[44rem]/code:mt-0 @max-[44rem]/code:mb-5"><NewSinceCheck /></p> : null}
          <WhatChanged key={key} row={row} board={board} code={code} isRead={isRead} isUnread={isUnread} />
        </div>
        <div className={cn('min-w-0', FOLDED_QUESTION.wrapper)}>
          <AnswerColumn question={question} heap={queue.heap!} board={board} code={code} isReading={isReading} onSkip={next === null ? null : () => queue.choose(next.key)} onUndone={queue.choose} />
        </div>
      </div>
      <CitedEvidence key={key} row={row} code={code} isRead={isRead} changes={changes} />
      {doc ? <div className={cn('-mt-4 -mr-8 -ml-10 flex flex-1', FOLDED_QUESTION.document)}>
        <div data-testid="review-document" className={ASKED_COLUMN}><AskedDocument via={OPENED_FROM_REVIEW} key={key} doc={doc} onRead={onRead} answers={marks} /></div>
        {map}
      </div> : null}
    </div>
  </div>;
}

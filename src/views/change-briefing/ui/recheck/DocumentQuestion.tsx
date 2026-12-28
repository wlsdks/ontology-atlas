import { useCallback, useId, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import type { VaultDoc } from '@/entities/docs-vault';
import type { CitedCode } from '@/shared/contract/document-recheck';
import { cn } from '@/shared/lib/cn';
import type { RecheckBoard } from '../../model/use-recheck-board';
import type { ReviewQueue } from '../../model/use-review-queue';
import { AnswerColumn } from './AnswerColumn';
import { questionOf, useRowLine } from './recheck-copy';
import { REVIEW_COLUMN, ReviewedDocument, useReviewedDocument } from './ReviewedDocument';
import { ReasonMark } from './ReviewList';

/** Beside a map the text starts under the pane's name; without one the document stands in the middle. */
const BESIDE_HEAD = 'ml-4 @max-[44rem]/pane:-ml-4';
const ALONE = 'mx-auto @max-[44rem]/pane:-ml-4';
const HEADING = 'mt-2 text-question font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] outline-hidden [overflow-wrap:anywhere] [word-break:keep-all]';

/** The whole document, with the question standing in it: under its first paragraph for one left open, under its title for a text that changed. While another is read in its place, the question stays at the column's foot. */
export function DocumentQuestion({ queue, board, code, map, readDoc, onRead }: { queue: ReviewQueue; board: RecheckBoard; code: CitedCode | null; map: ReactNode; readDoc: VaultDoc | null; onRead: (slug: string) => void }) {
  const { row } = queue.question!;
  const doc = useReviewedDocument(row);
  const [isRead, setRead] = useState(false);
  const onBodyPainted = useCallback(() => setRead(true), []);
  const card = <AskedInText queue={queue} board={board} code={code} isReading={readDoc === null && doc !== null && !isRead} />;
  const place = map === null ? ALONE : BESIDE_HEAD;
  return <div className="flex min-h-full">
    {readDoc ? <div className={cn(REVIEW_COLUMN, place, 'flex flex-col')}>
        <ReviewedDocument key={readDoc.slug} doc={readDoc} onRead={onRead} />
        <div data-testid="review-docked" className="sticky bottom-0 z-10 mt-auto bg-[color:var(--color-canvas)] px-[var(--measure-doc-gutter)] pb-7 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-8 before:bg-linear-to-t before:from-[color:var(--color-canvas)] before:to-transparent [&>section]:my-0">{card}</div>
      </div>
      : doc === null ? <div className={cn(REVIEW_COLUMN, place, 'px-[var(--measure-doc-gutter)] py-8')}>{card}</div>
      : <ReviewedDocument className={place} doc={doc} onRead={onRead} onBodyPainted={onBodyPainted} inset={{ place: row.reason === 'raised' ? 'lead' : 'title', block: card }} />}
    {map}
  </div>;
}

function AskedInText({ queue, board, code, isReading }: { queue: ReviewQueue; board: RecheckBoard; code: CitedCode | null; isReading: boolean }) {
  const t = useTranslations('changeBriefing.review');
  const rowLine = useRowLine(board.areaOf);
  const headingId = useId();
  const question = queue.question!;
  const { row } = question;
  const asks = t(questionOf(row), { concept: row.name });
  /** What a person left open is the question itself; the sentence that says so leads it. */
  const isOpen = row.reason === 'raised' && Boolean(row.note);
  const line = row.reason === 'raised' ? null : rowLine(row);
  const next = queue.beside(1);
  return <section aria-labelledby={headingId} data-testid="review-asks" className="-mx-4 my-6 rounded-panel bg-[color:var(--color-elevated)] p-4">
    {isOpen || line ? <p className="flex items-center gap-2 text-body text-[color:var(--color-text-tertiary)]">
      <ReasonMark reason={row.reason} />
      <span data-testid={isOpen ? 'review-asked' : undefined}>{isOpen ? asks : line}</span>
    </p> : null}
    <h3 id={headingId} data-asked tabIndex={-1} data-testid={isOpen ? 'review-says' : 'review-asked'} className={HEADING}>{isOpen ? row.note : asks}</h3>
    <AnswerColumn isInText question={question} heap={queue.heap!} board={board} code={code} isReading={isReading} onSkip={next === null ? null : () => queue.choose(next.key)} onUndone={queue.choose} />
  </section>;
}

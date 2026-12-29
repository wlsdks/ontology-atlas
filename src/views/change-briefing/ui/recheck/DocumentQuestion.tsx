import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { OPENED_FROM_REVIEW, type VaultDoc } from '@/entities/docs-vault';
import { useOpenFolderRoot } from '@/features/vault-ontology';
import type { CitedCode } from '@/shared/contract/document-recheck';
import { cn } from '@/shared/lib/cn';
import { ASKED_COLUMN, AskedCard, AskedDocument, useAskedDocument, type DocumentAnswerMarks } from '@/widgets/docs-vault';
import { useCorrectionOf } from '../../model/use-corrections';
import type { RecheckBoard } from '../../model/use-recheck-board';
import type { ReviewQueue } from '../../model/use-review-queue';
import { AnswerColumn } from './AnswerColumn';
import { questionOf, useRowLine } from './recheck-copy';
import { ReasonMark } from './ReviewList';

/** Beside a map the text starts under the pane's name; without one the document stands in the middle. */
const BESIDE_HEAD = 'ml-4 @max-[44rem]/pane:-ml-4';
const ALONE = 'mx-auto @max-[44rem]/pane:-ml-4';

/** The whole document, with the question standing under its title. While another is read in its place, the question stays at the column's foot. */
export function DocumentQuestion({ queue, board, code, map, readDoc, onRead }: { queue: ReviewQueue; board: RecheckBoard; code: CitedCode | null; map: ReactNode; readDoc: VaultDoc | null; onRead: (slug: string) => void }) {
  const { row } = queue.question!;
  const doc = useAskedDocument(row.docSlug);
  const [isRead, setRead] = useState(false);
  const onBodyPainted = useCallback(() => setRead(true), []);
  const card = <AskedInText queue={queue} board={board} code={code} isReading={readDoc === null && doc !== null && !isRead} />;
  const marks = useCorrectedMarks(row.docSlug);
  const place = map === null ? ALONE : BESIDE_HEAD;
  return <div className="flex min-h-full">
    {readDoc ? <div className={cn(ASKED_COLUMN, place, 'flex flex-col')}>
        <AskedDocument via={OPENED_FROM_REVIEW} key={readDoc.slug} doc={readDoc} onRead={onRead} />
        <div data-testid="review-docked" className="sticky bottom-0 z-10 mt-auto bg-[color:var(--color-canvas)] px-[var(--measure-doc-gutter)] pb-7 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-8 before:bg-linear-to-t before:from-[color:var(--color-canvas)] before:to-transparent [&>section]:my-0">{card}</div>
      </div>
      : doc === null ? <div className={cn(ASKED_COLUMN, place, 'px-[var(--measure-doc-gutter)] py-8')}>{card}</div>
      : <AskedDocument via={OPENED_FROM_REVIEW} className={place} doc={doc} onRead={onRead} onBodyPainted={onBodyPainted} inset={{ place: 'title', block: card }} answers={marks} />}
    {map}
  </div>;
}

/** The corrected words, marked where they stand in the document. */
export function useCorrectedMarks(docSlug: string | null): DocumentAnswerMarks | null {
  const t = useTranslations('changeBriefing.review.fix.turn');
  const { turn } = useCorrectionOf(useOpenFolderRoot(), docSlug);
  const stamp = turn?.phase === 'settled' ? (turn.passage?.stamp ?? null) : null;
  const words = t('written');
  return useMemo(() => (stamp === null ? null : { question: null, settled: new Map([[stamp, words]]) }), [stamp, words]);
}

function AskedInText({ queue, board, code, isReading }: { queue: ReviewQueue; board: RecheckBoard; code: CitedCode | null; isReading: boolean }) {
  const t = useTranslations('changeBriefing.review');
  const rowLine = useRowLine(board.areaOf);
  const question = queue.question!;
  const { row } = question;
  const next = queue.beside(1);
  return <AskedCard testId="review-asks" askedTestId="review-asked" mark={<ReasonMark reason={row.reason} />} kicker={rowLine(row) || null} asked={t(questionOf(row), { concept: row.name })}>
    <AnswerColumn isInText question={question} heap={queue.heap!} board={board} code={code} isReading={isReading} onSkip={next === null ? null : () => queue.choose(next.key)} onUndone={queue.choose} />
  </AskedCard>;
}

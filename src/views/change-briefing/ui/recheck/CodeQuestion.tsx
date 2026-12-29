import { useMemo } from 'react';
import { useTranslations } from 'use-intl';
import { OPENED_FROM_REVIEW } from '@/entities/docs-vault';
import type { CitedCode } from '@/shared/contract/document-recheck';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { TextPress } from '@/shared/ui/controls/text-press';
import { AskedDocument, useAskedDocument, type DocumentAnswerMarks } from '@/widgets/docs-vault';
import type { RecheckBoard } from '../../model/use-recheck-board';
import { useRecheckLines } from '../../model/use-recheck-lines';
import type { ReviewQueue } from '../../model/use-review-queue';
import { AnswerColumn } from './AnswerColumn';
import { CitedEvidence, useEvidenceSentence } from './CitedEvidence';
import { GUTTER, ONLY_NARROW, ONLY_WIDE, SIDE_SCROLL } from './code-question-layout';
import { useCorrectedMarks } from './DocumentQuestion';
import { NewSinceCheck } from './NewSinceCheck';
import { questionOf } from './recheck-copy';

/** The reader's text without its own page's gutter and title, a step smaller, the paragraphs written from the cited code set apart. */
const TEXT = '[--measure-doc-gutter:0px] [&>*]:mx-0 [&>*]:max-w-[calc(var(--measure-doc-column)_-_5rem)] [&>*]:px-0 [&>:first-child]:pt-0 [&>:first-child]:pb-7 [&_article>:first-child]:mt-0 [&_:is(p,ul,ol)]:text-body-lg [&_code]:bg-transparent [&_code]:px-0 [&_code]:text-[color:var(--color-text-tertiary)] [&_[data-cited]]:-mx-3 [&_[data-cited]]:rounded-card [&_[data-cited]]:bg-[color:var(--color-overlay-2)] [&_[data-cited]]:px-3 [&_[data-cited]]:py-2.5 [&_[data-cited]]:text-[color:var(--color-text-primary)]';

/** The document's marks with the places the question is about: the changed ones, or all while none changed. */
function useMarks(docSlug: string | null, code: CitedCode | null): DocumentAnswerMarks | null {
  const corrected = useCorrectedMarks(docSlug);
  return useMemo(() => {
    const places = code?.places ?? [];
    const changed = places.filter((place) => place.changed + place.added > 0);
    const cited = [...new Set((changed.length > 0 ? changed : places).map(({ path }) => `${path}:L`))];
    return cited.length === 0 ? corrected : { ...corrected, cited };
  }, [code, corrected]);
}

/**
 * One description, asked about beside what changed in the code it was written from, with the answers always
 * at the foot. `scrollKey` names the question, whose places the two sides keep.
 */
export function CodeQuestion({ queue, board, code, isRead, isUnread, onRead, scrollKey }: { queue: ReviewQueue; board: RecheckBoard; code: CitedCode | null; isRead: boolean; isUnread: boolean; onRead: (slug: string) => void; scrollKey: string }) {
  const t = useTranslations('changeBriefing.review');
  const recheck = useTranslations('changeBriefing.recheck');
  const intent = useFocusIntent();
  const question = queue.question!;
  const { key, row } = question;
  const doc = useAskedDocument(row.docSlug);
  const citesLines = (code?.places.length ?? 0) > 0;
  const { isRead: areFilesRead } = useRecheckLines(isRead && !citesLines ? board.changesOf(row) : null);
  const evidence = useEvidenceSentence(row, code, isUnread);
  const marks = useMarks(row.docSlug, code);
  const next = queue.beside(1);
  const says = code?.says ?? row.summary ?? null;
  const [isWhole, setWhole] = useArrivalMemory(`${scrollKey}:whole`, false);
  /** A narrow pane starts with the words the question is about, and unfolds the document in their place. */
  const isFolded = doc !== null && says !== null && !isWhole;
  const page = useKeptScroll(scrollKey);
  const text = useKeptScroll<HTMLElement>(`${scrollKey}:text`);
  const showWhole = () => {
    setWhole(true);
    intent.focus(() => document.querySelector<HTMLElement>('[data-testid="review-text"]'), { preventScroll: true });
  };
  return <div data-testid="review-asks" aria-busy={!isRead || !areFilesRead} className="@container/code flex min-h-0 flex-1 flex-col">
    <div ref={page} data-testid="review-pane-scroll" data-pane-scroll className="flex min-h-0 flex-1 flex-col @max-[60rem]/code:block @max-[60rem]/code:overflow-y-auto">
      <div className={cn('flex-none pt-5.5 pb-4.5', GUTTER)}>
        <h3 data-asked tabIndex={-1} data-testid="review-asked" className="text-question font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] outline-hidden [overflow-wrap:anywhere] [word-break:keep-all]">{t(questionOf(row), { concept: row.name })}</h3>
        <p className="mt-1 flex min-h-6 flex-wrap items-center gap-x-3 text-body-lg text-[color:var(--color-text-secondary)] [word-break:keep-all]">
          <span data-testid="review-evidence">{isRead ? evidence : null}</span>
          {row.isNew ? <NewSinceCheck /> : null}
        </p>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,5fr)_minmax(0,7fr)] border-t border-[color:var(--color-divider)] @max-[60rem]/code:block">
        <section key={key} ref={text} data-testid="review-text" tabIndex={0} aria-label={recheck('documentSays')} className={cn('atlas-scroll-quiet pt-4.5 outline-offset-[-2px]', GUTTER, '@min-[60rem]/code:pr-7', SIDE_SCROLL)}>
          {doc ? <div data-testid="review-document" className={cn(isFolded && ONLY_WIDE)}><AskedDocument via={OPENED_FROM_REVIEW} titleDrawnAbove className={TEXT} doc={doc} onRead={onRead} answers={marks} /></div> : null}
          {says !== null && (doc === null || isFolded) ? <div className={cn('pb-4.5', doc !== null && ONLY_NARROW)}>
            <p data-testid="review-says" className={cn('max-w-[var(--measure-prose)] whitespace-pre-line text-body-lg text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]', doc !== null && 'line-clamp-9')}>{says}</p>
            {doc !== null ? <TextPress data-testid="review-whole-text" className="mt-2" onClick={showWhole}>{t('wholeText')}</TextPress> : null}
          </div> : null}
        </section>
        <CitedEvidence key={`evidence:${key}`} row={row} board={board} code={code} isRead={isRead} scrollKey={`${scrollKey}:code`} />
      </div>
    </div>
    <AnswerColumn question={question} heap={queue.heap!} board={board} code={code} isReading={!isRead || !areFilesRead} onSkip={next === null ? null : () => queue.choose(next.key)} onUndone={queue.choose} />
  </div>;
}

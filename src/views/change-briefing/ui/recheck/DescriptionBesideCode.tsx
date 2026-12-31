import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { OPENED_FROM_REVIEW } from '@/entities/docs-vault';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { TextPress } from '@/shared/ui/controls/text-press';
import { AskedDocument, useAskedDocument, type DocumentAnswerMarks } from '@/widgets/docs-vault';
import { GUTTER, ONLY_NARROW, ONLY_WIDE, SIDE_SCROLL } from './code-question-layout';
import { useAskedWordsInView } from './use-asked-words';

/** The reader's text without its own page's gutter and title, a step smaller, the paragraphs written from the cited code set apart. */
const TEXT = '[--measure-doc-gutter:0px] [&>*]:mx-0 [&>*]:max-w-[calc(var(--measure-doc-column)_-_5rem)] [&>*]:px-0 [&>:first-child]:pt-0 [&>:first-child]:pb-7 [&_article>:first-child]:mt-0 [&_:is(p,ul,ol)]:text-body-lg [&_code]:bg-transparent [&_code]:px-0 [&_code]:text-[color:var(--color-text-tertiary)] [&_[data-cited]]:scroll-my-4 [&_[data-cited]]:-mx-3 [&_[data-cited]]:rounded-card [&_[data-cited]]:bg-[color:var(--color-overlay-2)] [&_[data-cited]]:px-3 [&_[data-cited]]:py-2.5 [&_[data-cited]]:text-[color:var(--color-text-primary)] [&_li_[data-cited]]:-mx-1.5 [&_li_[data-cited]]:px-1.5 [&_li_[data-cited]]:py-1 [&_del+ins]:ml-1 [&_ins]:rounded-[var(--radius-micro)] [&_ins]:bg-[color:var(--color-success-a20)] [&_ins]:px-0.5 [&_ins]:no-underline [&_ins[data-withheld]]:bg-[color:var(--color-overlay-3)] [&_del]:text-[color:var(--color-text-tertiary)]';

/** In a narrow pane, of a text with marked words, the paragraphs that hold them: the rest would push the code away. */
const ONLY_MARKED = '@max-[60rem]/code:[&_article:has([data-cited])>*:not([data-cited]):not(:has([data-cited]))]:hidden @max-[60rem]/code:[&_article:has([data-cited])_li:not(:has([data-cited]))]:hidden @max-[60rem]/code:[&:has([data-cited])_[data-testid=review-relations]]:hidden';

/**
 * One description beside the code it was written from, under what is said of it, with the presses always at the
 * foot. `scrollKey` names it, whose places the two sides keep.
 */
export function DescriptionBesideCode({ testId, scrollKey, docSlug, heading, line, says, marks, isMarked, isBusy, onRead, code, foot }: {
  testId: string;
  scrollKey: string;
  docSlug: string | null;
  heading: string;
  /** Under the heading. */
  line: ReactNode;
  /** The words of the document its code is about, which a narrow pane starts with. */
  says: string | null;
  marks: DocumentAnswerMarks | null;
  /** The marks are words an agent named, which come into view first. */
  isMarked: boolean;
  isBusy: boolean;
  onRead: (slug: string) => void;
  code: ReactNode;
  foot: ReactNode;
}) {
  const t = useTranslations('changeBriefing.review');
  const documentSays = useTranslations('changeBriefing.recheck')('documentSays');
  const intent = useFocusIntent();
  const doc = useAskedDocument(docSlug);
  const [isWhole, setWhole] = useArrivalMemory(`${scrollKey}:whole`, false);
  const isFolded = doc !== null && !isWhole && (isMarked || says !== null);
  const startsWithSays = says !== null && !isMarked;
  const page = useKeptScroll(scrollKey);
  const text = useKeptScroll<HTMLElement>(`${scrollKey}:text`);
  useAskedWordsInView(scrollKey, isMarked);
  const showWhole = () => {
    setWhole(true);
    intent.focus(() => document.querySelector<HTMLElement>('[data-testid="review-text"]'), { preventScroll: true });
  };
  return <div data-testid={testId} aria-busy={isBusy} className="@container/code flex min-h-0 flex-1 flex-col">
    <div ref={page} data-testid="review-pane-scroll" data-pane-scroll className="flex min-h-0 flex-1 flex-col @max-[60rem]/code:block @max-[60rem]/code:overflow-y-auto">
      <div className={cn('flex-none pt-5.5 pb-4.5', GUTTER)}>
        <h3 data-asked tabIndex={-1} data-testid="review-asked" className="text-question font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] outline-hidden [overflow-wrap:anywhere] [word-break:keep-all]">{heading}</h3>
        <div className="mt-1 flex min-h-6 flex-wrap items-center gap-x-3 text-body-lg text-[color:var(--color-text-secondary)] [word-break:keep-all]">{line}</div>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,5fr)_minmax(0,7fr)] border-t border-[color:var(--color-divider)] @max-[60rem]/code:block">
        <section key={scrollKey} ref={text} data-testid="review-text" tabIndex={0} aria-label={documentSays} className={cn('atlas-scroll-quiet pt-4.5 outline-offset-[-2px]', GUTTER, '@min-[60rem]/code:pr-7', SIDE_SCROLL)}>
          {doc ? <div data-testid="review-document" className={cn(isFolded && (startsWithSays ? ONLY_WIDE : ONLY_MARKED))}><AskedDocument via={OPENED_FROM_REVIEW} titleDrawnAbove className={TEXT} doc={doc} onRead={onRead} answers={marks} /></div> : null}
          {startsWithSays && (doc === null || isFolded) ? <p data-testid="review-says" className={cn('max-w-[var(--measure-prose)] whitespace-pre-line text-body-lg text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]', doc === null ? 'pb-4.5' : cn('line-clamp-9', ONLY_NARROW))}>{says}</p> : null}
          {isFolded ? <TextPress data-testid="review-whole-text" className={cn('mt-2 mb-4.5', ONLY_NARROW)} onClick={showWhole}>{t('wholeText')}</TextPress> : null}
        </section>
        {code}
      </div>
    </div>
    {foot}
  </div>;
}

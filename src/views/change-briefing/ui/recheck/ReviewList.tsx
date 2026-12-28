import { useLayoutEffect, useMemo } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { CircleHelp, FilePen, FileX } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { listboxOptionId } from '@/shared/lib/list-rows/listbox-option-id';
import { useWindowedRows } from '@/shared/lib/list-rows/use-windowed-rows';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import type { RecheckRow } from '../../model/recheck';
import type { Heap, Question } from '../../model/review-queue';
import type { ReviewQueue } from '../../model/use-review-queue';
import { checkedDay } from './recheck-copy';

const ROW_ESTIMATE_PX = 36;
const optionId = (key: string) => listboxOptionId('review', key);

/** Why a document waits that no heap's name says. */
export function ReasonMark({ reason, className }: { reason: RecheckRow['reason']; className?: string }) {
  const Mark = reason === 'raised' ? CircleHelp : reason === 'changed-since-review' ? FilePen : FileX;
  return <Mark size={ICON_SIZE.md} aria-hidden className={cn('flex-none', reason === 'raised' ? 'text-[color:var(--color-status-warning)]' : 'text-[color:var(--color-text-tertiary)]', className)} />;
}

/**
 * Every question that waits, heap after heap, with the one on screen marked. One tab stop: Up, Down, Home
 * and End choose, and what is chosen opens beside the list. Only the rows in view are in the DOM.
 */
export function ReviewList({ queue, areaOf, heightsKey, onEnter }: {
  queue: ReviewQueue;
  areaOf: (row: RecheckRow) => string | null;
  /** Names the measured rows for the app's run, beside the scroller's kept place. */
  heightsKey: string;
  /** Enter on the list: the person goes into the question. */
  onEnter: () => void;
}) {
  const t = useTranslations('changeBriefing.review');
  const { listed, at, question, choose } = queue;
  const chosen = question?.key ?? null;
  /** The heap each question opens or stands in. A list of nothing but decisions says why on each row, so it needs no title. */
  const rows = useMemo(() => {
    const isTitled = queue.heaps.length > 1 || queue.heaps[0]?.name !== 'decide';
    return queue.heaps.flatMap((heap) => heap.questions.map((each, place) => ({ question: each, heap, isFirst: place === 0 && isTitled })));
  }, [queue.heaps]);
  const [range, listRef, scrollToRow] = useWindowedRows<HTMLDivElement>({ count: rows.length, estimate: ROW_ESTIMATE_PX, heightsKey });
  useLayoutEffect(() => {
    if (chosen !== null) scrollToRow(at);
  }, [at, chosen, scrollToRow]);
  const isChosenDrawn = at >= range.start && at < range.end;
  const step = (key: string): number | null => {
    if (key === 'ArrowDown') return Math.min(at + 1, listed.length - 1);
    if (key === 'ArrowUp') return Math.max(at - 1, 0);
    if (key === 'Home') return 0;
    return key === 'End' ? listed.length - 1 : null;
  };
  return <div
    ref={listRef}
    role="listbox"
    tabIndex={0}
    aria-label={t('list.label')}
    aria-activedescendant={chosen !== null && isChosenDrawn ? optionId(chosen) : undefined}
    data-testid="review-list"
    onKeyDown={(event) => {
      if (isImeComposing(event)) return;
      const to = step(event.key);
      if (to === null && event.key !== 'Enter') return;
      event.preventDefault();
      if (to === null) onEnter();
      else choose(listed[to]!.key);
    }}
    style={{ paddingTop: range.before, paddingBottom: range.after }}
    className={cn('group/list flex min-w-0 flex-col rounded-card focus-visible:outline-hidden', !isChosenDrawn && 'focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]')}
  >
    {rows.slice(range.start, range.end).map(({ question: each, heap, isFirst }, offset) => {
      const index = range.start + offset;
      return <div key={each.key} role="presentation" data-row-index={index} className="min-w-0 scroll-my-2 pb-0.5">
        {isFirst ? <HeapTitle heap={heap} className={index > 0 ? 'mt-4' : undefined} /> : null}
        <Row question={each} heap={heap} area={areaOf(each.row)} place={index + 1} total={rows.length} isChosen={each.key === chosen} onChoose={() => choose(each.key)} />
      </div>;
    })}
  </div>;
}

/** Each row says its heap to a screen reader, so the title is drawn alone. */
function HeapTitle({ heap: { name, questions }, className }: { heap: Heap; className?: string }) {
  const t = useTranslations('changeBriefing.review.heaps');
  const fresh = questions.filter(({ row }) => row.isNew).length;
  return <p aria-hidden data-testid="review-heap" data-heap={name} className={cn('flex h-8 items-center gap-2 px-3 text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]', className)}>
    <span className="truncate">{t(name)}</span>
    <span className="font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{questions.length}</span>
    {fresh > 0 ? <span data-testid="review-heap-new" className="text-label font-normal text-[color:var(--color-indigo-text-soft)]">{t('new', { count: fresh })}</span> : null}
  </p>;
}

function Row({ question: { key, row }, heap, area, place, total, isChosen, onChoose }: {
  question: Question; heap: Heap; area: string | null; place: number; total: number; isChosen: boolean; onChoose: () => void;
}) {
  const t = useTranslations('changeBriefing.review');
  const recheck = useTranslations('changeBriefing.recheck');
  const locale = useLocale();
  const isDecision = heap.name === 'decide';
  const reason = isDecision ? t(row.reason === 'raised' ? 'list.raised' : row.reason === 'changed-since-review' ? 'list.edited' : 'list.unread')
    : row.checkedOn !== undefined ? recheck('checkedOn', { date: checkedDay(locale, row.checkedOn) }) : row.isNew ? recheck('newSinceCheck') : null;
  return <div
    id={optionId(key)}
    role="option"
    aria-selected={isChosen}
    aria-setsize={total}
    aria-posinset={place}
    data-testid="review-row"
    data-review-row={key}
    onClick={onChoose}
    className={cn('flex cursor-default items-start gap-2.5 rounded-card px-3 transition-colors', isDecision ? 'py-2.5' : 'py-1.5',
      isChosen ? 'bg-[color:var(--color-raised)] group-focus-visible/list:ring-2 group-focus-visible/list:ring-inset group-focus-visible/list:ring-[color:var(--color-indigo-focus-ring)]' : 'hover:bg-[color:var(--color-overlay-2)]')}
  >
    {isDecision ? <ReasonMark reason={row.reason} className="mt-0.5" /> : null}
    <span className="min-w-0 flex-1">
      <span className="flex items-baseline gap-3">
        <span title={row.name} className={cn('min-w-0 flex-1 truncate', isDecision ? 'text-body-lg' : 'text-body', isChosen ? 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>{row.name}</span>
        {isDecision ? null : <span className="sr-only">{t(`heaps.${heap.name}`)}</span>}
        {area ? <span className="max-w-[45%] flex-none truncate text-body text-[color:var(--color-text-tertiary)]">{area}</span> : null}
      </span>
      {reason ? <span className="block truncate text-body text-[color:var(--color-text-tertiary)]">{reason}</span> : null}
    </span>
  </div>;
}

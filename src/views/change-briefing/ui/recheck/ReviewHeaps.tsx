import { useTranslations } from 'use-intl';
import { controlClass } from '@/shared/ui/control-class';
import type { ReviewQueue } from '../../model/use-review-queue';

/** The kinds of question waiting and how many of each; one is on screen at a time. */
export function ReviewHeaps({ queue }: { queue: ReviewQueue }) {
  const t = useTranslations('changeBriefing.review.heaps');
  if (!queue.isReady || queue.heaps.length < 2) return null;
  return <div role="group" aria-label={t('label')} data-testid="review-heaps" className="flex items-center gap-1">
    {queue.heaps.map(({ name, questions }) => <button key={name} type="button" data-heap={name} aria-pressed={name === queue.heap?.name} onClick={() => queue.openHeap(name)}
      className={controlClass({ shape: 'chip', size: 'md', active: name === queue.heap?.name, hoverSurface: 'lift', hoverInk: 'strong', className: 'gap-1.5 text-body' })}>
      {t(name)}<span className="tabular-nums text-[color:var(--color-text-tertiary)]">{questions.length}</span>
    </button>)}
  </div>;
}

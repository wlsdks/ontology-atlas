import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui/control-class';
import type { Question } from '../../model/review-queue';
import type { ReviewQueue } from '../../model/use-review-queue';

/** The kinds of question waiting and how many of each; one is on screen at a time. */
export function ReviewHeaps({ queue, onOpened, className }: { queue: ReviewQueue; onOpened?: () => void; className?: string }) {
  const t = useTranslations('changeBriefing.review.heaps');
  if (!queue.isReady || queue.heaps.length < 2) return null;
  const newIn = (questions: readonly Question[]) => questions.filter(({ row }) => row.isNew).length;
  return <div role="group" aria-label={t('label')} data-testid="review-heaps" className={cn('flex items-center gap-1', className)}>
    {queue.heaps.map(({ name, questions }) => <button key={name} type="button" data-heap={name} aria-pressed={name === queue.heap?.name} onClick={() => {
        queue.openHeap(name);
        onOpened?.();
      }}
      className={controlClass({ shape: 'chip', size: 'md', active: name === queue.heap?.name, hoverSurface: 'lift', hoverInk: 'strong', className: 'gap-1.5 text-body' })}>
      {t(name)}<span className="tabular-nums text-[color:var(--color-text-tertiary)]">{questions.length}</span>
      {newIn(questions) > 0 ? <span data-testid="review-heap-new" className="text-label text-[color:var(--color-indigo-text-soft)]">{t('new', { count: newIn(questions) })}</span> : null}
    </button>)}
  </div>;
}

/** On a narrow page the kinds stand behind the button beside them, whose dot says one of them is on. */
export function HeapsDot({ queue }: { queue: ReviewQueue }) {
  if (!queue.isReady || queue.heaps.length < 2) return null;
  return <span aria-hidden data-testid="review-heaps-dot" className="absolute right-0.5 top-0.5 hidden size-2 rounded-full bg-[color:var(--color-indigo-accent)] ring-2 ring-[color:var(--color-canvas)] @max-fold/page:block" />;
}

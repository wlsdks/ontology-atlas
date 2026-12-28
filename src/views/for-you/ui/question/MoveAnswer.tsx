import { useId } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';

import { forYouRowKey, type ForYouQuestionRow } from '../../model/for-you-row';
import { PRIMARY, QUIET_BUTTON, SECONDARY } from '../stage-parts';

/**
 * Where the words typed for a question its document no longer asks can go: what that document asks
 * now. The person says which one it is, since Atlas cannot tell a reworded question from a new one.
 */
export function MoveAnswer({ to, onMove, empty }: {
  to: readonly ForYouQuestionRow[];
  onMove: (to: ForYouQuestionRow) => void;
  /** Nothing is typed yet, so the press only opens the question. */
  empty: boolean;
}) {
  const t = useTranslations('forYou');
  const id = useId();
  return (
    <section aria-labelledby={`${id}-now`} className="mt-3.5 border-t border-[color:var(--color-border-strong)] pt-3">
      <h4 id={`${id}-now`} className={cn('mb-1.5 text-body leading-body font-[var(--font-weight-emphasis)]', SECONDARY)}>{t('answer.asksNow')}</h4>
    <ul data-testid="for-you-moves" className="flex flex-col divide-y divide-[color:var(--color-divider)]">
      {to.map((row, index) => (
        <li key={forYouRowKey(row)} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5 first:pt-0.5">
          <p id={`${id}-${index}`} className={cn('min-w-0 flex-1 basis-56 break-keep text-body leading-body [overflow-wrap:anywhere]', PRIMARY)}>{row.statement}</p>
          <Button variant="outline" size="sm" className={cn('flex-none', QUIET_BUTTON)} data-testid="for-you-move" aria-describedby={`${id}-${index}`} onClick={() => onMove(row)}>
            {t(empty ? 'answer.answerThis' : 'answer.move')}
          </Button>
        </li>
      ))}
    </ul>
    </section>
  );
}

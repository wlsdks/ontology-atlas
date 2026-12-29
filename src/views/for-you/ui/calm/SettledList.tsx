import { useFormatter, useTranslations } from 'use-intl';

import type { SettledAnswer } from '@/shared/contract/vault';
import { cn } from '@/shared/lib/cn';
import { DrawnCheck } from '@/shared/motion/status-glyphs/DrawnCheck';
import { RowButton } from '@/shared/ui';

import { settledAnswerKey } from '../../model/settled-answer-key';
import { settledDay } from '../../model/settled-day';
import { GroupHeading, QUEUE_ROW } from '../ForYouQueue';
import { PRIMARY, SECONDARY, TERTIARY } from '../stage-parts';

/** What was settled in this folder, the newest first: each opens its document beside the list. */
export function SettledList({ answers, chosen, onChoose }: { answers: readonly SettledAnswer[]; chosen: string | null; onChoose: (key: string) => void }) {
  const t = useTranslations('forYou');
  const format = useFormatter();
  return (
    <section aria-labelledby="for-you-recent" data-testid="for-you-recent">
      <GroupHeading id="for-you-recent" count={answers.length}>{t('recent')}</GroupHeading>
      <ul className="flex flex-col gap-0.5">
        {answers.map((answer) => {
          const key = settledAnswerKey(answer);
          const isChosen = key === chosen;
          return (
            <li key={key} data-testid="for-you-recent-row">
              <RowButton data-settled-key={key} active={isChosen} aria-current={isChosen ? 'true' : undefined} hoverSurface="lift" className={cn(QUEUE_ROW, isChosen && 'bg-[color:var(--color-raised)]')} onClick={() => onChoose(key)} onFocus={() => onChoose(key)}>
                <span aria-hidden className="mt-1 grid size-4 place-items-center text-[color:var(--color-status-success)]"><DrawnCheck size={14} drawn={false} /></span>
                <span className="flex min-w-0 flex-col">
                  <span title={answer.text} className={cn('line-clamp-2 break-keep text-body-lg leading-body-lg font-[var(--font-weight-signature)] [overflow-wrap:anywhere]', isChosen ? PRIMARY : SECONDARY)}>{answer.text}</span>
                  <span className={cn('mt-0.5 truncate text-body leading-body', TERTIARY)}>{answer.name ?? answer.slug.split('/').at(-1)}</span>
                </span>
                <span className={cn('text-body leading-body-lg whitespace-pre tabular-nums', TERTIARY)}>{settledDay(format, answer.date)}</span>
              </RowButton>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

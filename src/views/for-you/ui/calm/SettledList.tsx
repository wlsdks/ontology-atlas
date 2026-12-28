import type { ReactNode } from 'react';
import { useFormatter, useLocale, useTranslations } from 'use-intl';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { DrawnCheck } from '@/shared/motion/status-glyphs/DrawnCheck';
import { RowButton } from '@/shared/ui';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { Link } from '@/shared/ui/routing/link';

import { settledDay } from '../../model/settled-day';
import type { LedgerEntry, SettledEntry } from '../../model/settled-entries';
import { GroupHeading, QUEUE_ROW } from '../ForYouQueue';
import { changeLineOf, kindTitle, WATCH_SESSIONS } from '../harness-text';
import { PRIMARY, SECONDARY, TERTIARY } from '../stage-parts';

/** What was settled in this folder, the newest first: an answer opens its document beside the list, a memory proposal leads to Improve. */
export function SettledList({ entries, chosen, onChoose }: { entries: readonly SettledEntry[]; chosen: string | null; onChoose: (key: string) => void }) {
  const t = useTranslations('forYou');
  const tImprove = useTranslations('harnessImprove');
  const format = useFormatter();
  const row = (name: string, sub: string | null, day: string, isChosen: boolean) => (
    <>
      <span className="flex min-w-0 flex-col">
        <span title={name} className={cn('line-clamp-2 break-keep text-body-lg leading-body-lg font-[var(--font-weight-signature)] [overflow-wrap:anywhere]', isChosen ? PRIMARY : SECONDARY)}>{name}</span>
        {sub ? <span data-testid="for-you-recent-outcome" className={cn('mt-0.5 truncate text-body leading-body tabular-nums', TERTIARY)}>{sub}</span> : null}
      </span>
      <span className={cn('text-body leading-body-lg whitespace-pre tabular-nums', TERTIARY)}>{day}</span>
    </>
  );
  return (
    <section aria-labelledby="for-you-recent" data-testid="for-you-recent">
      <GroupHeading id="for-you-recent" count={entries.length}>{t('recent')}</GroupHeading>
      <ul className="flex flex-col gap-0.5">
        {entries.map((entry) => (
          <li key={entry.key} data-testid="for-you-recent-row" data-entry={entry.kind}>
            {entry.kind === 'answer' ? (
              <RowButton data-settled-key={entry.key} active={entry.key === chosen} aria-current={entry.key === chosen ? 'true' : undefined} hoverSurface="lift" className={cn(QUEUE_ROW, entry.key === chosen && 'bg-[color:var(--color-raised)]')} onClick={() => onChoose(entry.key)} onFocus={() => onChoose(entry.key)}>
                <span aria-hidden className="mt-1 grid size-4 place-items-center text-[color:var(--color-status-success)]"><DrawnCheck size={14} drawn={false} /></span>
                {row(entry.answer.text, entry.answer.name ?? entry.answer.slug.split('/').at(-1)!, settledDay(format, entry.answer.date), entry.key === chosen)}
              </RowButton>
            ) : (
              <Link {...DESTINATION_ADDRESS.architecture} className={cn(QUEUE_ROW, 'rounded-card transition-colors hover:bg-[color:var(--color-overlay-2)]')}>
                <AtlasIcon name="harness" className={cn('mt-1 size-4', TERTIARY)} />
                <LedgerRow entry={entry}>{(outcome) => row(kindTitle(tImprove, entry.proposal), outcome, format.dateTime(new Date(entry.atMs), { month: 'short', day: 'numeric' }), false)}</LedgerRow>
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What came of a decided proposal: a verdict word, then the figure before and after, how many sessions are left, or when it returns. */
function LedgerRow({ entry, children }: { entry: LedgerEntry; children: (outcome: string | null) => ReactNode }) {
  const t = useTranslations('forYou');
  const locale = useLocale();
  const says = (): (string | null)[] => {
    if (entry.kind === 'notNow') return [t('verdict.notNow'), t('verdict.notNowLine')];
    if (entry.kind === 'never') return [t('verdict.never')];
    if (entry.verdict) return [t(`verdict.${entry.verdict}`), entry.before !== null && entry.after !== null ? changeLineOf(t, entry.proposal, entry.before, entry.after, locale) : null];
    return entry.watching === null ? [] : [t('verdict.watching'), t('verdict.watchingLine', { rest: Math.max(0, WATCH_SESSIONS - entry.watching) })];
  };
  return children(says().filter(Boolean).join(' · ') || null);
}

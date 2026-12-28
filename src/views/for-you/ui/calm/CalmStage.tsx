import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useUntoldPhrase, type ToReviewCounts } from '@/features/vault-ontology';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { buttonVariants } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { StateDot } from '@/shared/ui/measure';
import { Link } from '@/shared/ui/routing/link';

import { PRIMARY, TERTIARY } from '../stage-parts';

export interface CalmProps {
  /** Worktree names of the sessions working now; `null` when the list is not read. */
  working: readonly string[] | null;
  /** What Review lists or could not tell; with any, the page points there instead of saying nothing is left. */
  toReview: ToReviewCounts | null;
  /** The lines naming sources that could not be read, drawn instead of the calm sentence. */
  notRead: ReactNode;
}

/** That nothing waits, or what is left to read elsewhere: `head` over the list of what was settled, `page` alone in the middle. */
export function CalmWords({ toReview, notRead, size }: Omit<CalmProps, 'working'> & { size: 'head' | 'page' }) {
  const t = useTranslations('forYou');
  const untoldPhrase = useUntoldPhrase();
  if (notRead) return notRead;
  const left = toReview === null || toReview.kind === 'none' ? null : toReview;
  const line = cn('mt-1.5 break-keep text-body leading-body', TERTIARY);
  return (
    <>
      <h2 data-testid="for-you-calm" className={cn('break-keep font-[var(--font-weight-strong)]', size === 'page' ? 'text-question' : 'text-title', PRIMARY)}>
        {left === null ? t('calm') : left.kind === 'due' ? t('toReview.title', { count: left.total }) : t('toReview.untold', { count: left.untold })}
      </h2>
      <p className={line}>{t(left ? 'toReview.body' : 'calmBody')}</p>
      {left?.kind === 'due' && left.untold > 0 ? <p data-testid="for-you-untold" className={line}>{untoldPhrase(left.untold)}</p> : null}
      {left ? <Link {...DESTINATION_ADDRESS.changes} data-testid="for-you-to-review" className={cn(buttonVariants({ variant: 'primary', size: 'sm' }), 'mt-3.5')}>{t('toReview.open')}</Link> : null}
    </>
  );
}

/** Nothing waits and nothing is chosen to read: small, in the middle of the sheet, with the way to what is still at work. */
export function CalmStage({ working, ...words }: CalmProps) {
  const t = useTranslations('forYou');
  return (
    <div data-testid="for-you-calm-page" className="flex h-full flex-col items-center px-8 text-center before:flex-[2_0_0] before:content-[''] after:flex-[3_0_0] after:content-['']">
      <div className="max-w-md">
        <CalmWords size="page" {...words} />
        {working?.length ? (
          <p data-testid="for-you-calm-working" className="mt-5 flex items-center justify-center gap-4 text-body leading-body">
            <StateDot tone="live" className={TERTIARY}>{t('calmWorking', { running: working.length })}</StateDot>
            <Link {...DESTINATION_ADDRESS.workStatus} className={controlClass({ shape: 'link', size: 'md', tone: 'secondary', hoverInk: 'strong' })}>{t('seeWork')}</Link>
          </p>
        ) : null}
      </div>
    </div>
  );
}

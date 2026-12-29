import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useUntoldPhrase, type ToReviewCounts } from '@/features/vault-ontology';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { withSearch, type AppAddress } from '@/shared/lib/navigation/app-address';
import { buttonVariants } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

import { useMemoryProposalCount } from '../../model/use-memory-proposal-count';
import { ACT_LINK, PRIMARY, SECONDARY, TERTIARY } from '../stage-parts';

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
      <h2 data-testid="for-you-calm" className={cn('break-keep font-[var(--font-weight-emphasis)]', size === 'page' ? 'text-question' : 'text-title', PRIMARY)}>
        {left === null ? t('calm') : left.kind === 'due' ? t('toReview.title', { count: left.total }) : t('toReview.untold', { count: left.untold })}
      </h2>
      <p className={line}>{t(left ? 'toReview.body' : 'calmBody')}</p>
      {left?.kind === 'due' && left.untold > 0 ? <p data-testid="for-you-untold" className={line}>{untoldPhrase(left.untold)}</p> : null}
      {left ? <Link {...DESTINATION_ADDRESS.changes} data-testid="for-you-to-review" className={cn(buttonVariants({ variant: 'primary', size: 'sm' }), 'mt-3.5')}>{t('toReview.open')}</Link> : null}
    </>
  );
}

/** What goes on or waits on another screen, and the way there: two cells of the grid it stands in. */
function Elsewhere({ testId, to, door, children }: { testId: string; to: AppAddress; door: string; children: ReactNode }) {
  return (
    <p data-testid={testId} className="contents">
      <span className={cn('break-keep', SECONDARY)}>{children}</span>
      <Link {...to} className={cn(ACT_LINK, 'justify-self-start')}>{door}</Link>
    </p>
  );
}

/** The one line that leads to the memory proposals, which wait in Harness and never here. */
export function MemoryProposalsLine() {
  const t = useTranslations('forYou');
  const count = useMemoryProposalCount();
  if (count === 0) return null;
  return <Elsewhere testId="for-you-calm-improve" to={withSearch(DESTINATION_ADDRESS.architecture, { view: 'improve' })} door={t('action.improve')}>{t('calmImprove', { count })}</Elsewhere>;
}

/** Nothing waits and nothing is chosen to read: small, in the middle of the page, with the ways to what goes on elsewhere. */
export function CalmStage({ working, ...words }: CalmProps) {
  const t = useTranslations('forYou');
  return (
    <div data-testid="for-you-calm-page" className="flex h-full flex-col items-center px-8 text-center before:flex-[3_0_0] before:content-[''] after:flex-[4_0_0] after:content-['']">
      <div className="max-w-lg">
        <CalmWords size="page" {...words} />
        <div className="mt-6.5 grid grid-cols-[auto_auto] items-baseline justify-center gap-x-5 gap-y-1.5 text-left text-body leading-body empty:hidden">
          {working?.length ? <Elsewhere testId="for-you-calm-working" to={DESTINATION_ADDRESS.workStatus} door={t('seeWork')}>{t('calmWorking', { running: working.length })}</Elsewhere> : null}
          <MemoryProposalsLine />
        </div>
      </div>
    </div>
  );
}

import { useEffect } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { HARNESS_IMPROVE_KINDS, type HarnessImproveProposal, type HarnessImproveState } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { Button } from '@/shared/ui';

import { proposalUnit } from '../improve/improve-board';
import { CheckProgress } from '../improve/improve-check-panels';
import { kindTitle, problemText, shareText, shareWords } from '../improve/improve-text';
import { StartHeroFrame } from './StartHeroFrame';

/**
 * What a check reads, keeps and sends, before the first one: no check starts until this, or the same
 * facts on Improve, has rendered once, so it reports that after the commit that painted it.
 */
export function CheckNotice({ onRendered }: { onRendered: (() => void) | null }) {
  const t = useTranslations('harnessImprove');
  useEffect(() => {
    onRendered?.();
  }, [onRendered]);
  return <span role="note" data-testid="harness-improve-notice">{t('shell.line')}</span>;
}

/** Nothing was measured yet: the seven work patterns a check measures, each with its empty bar. */
export function UnmeasuredHero({ state, running, titleId, onNoticeRendered, onCheck, onOpen }: {
  state: HarnessImproveState;
  running: boolean;
  titleId: string;
  onNoticeRendered: (() => void) | null;
  onCheck: () => void;
  onOpen: () => void;
}) {
  const t = useTranslations('harnessStart');
  const improve = useTranslations('harnessImprove');
  const { kind, done, total } = state.status;
  return (
    <StartHeroFrame
      kind="unmeasured"
      titleId={titleId}
      title={t(kind === 'checking' ? 'unmeasured.running' : 'unmeasured.title')}
      lead={<>{t('unmeasured.lead')} <CheckNotice onRendered={onNoticeRendered} /></>}
      picture={running ? (
        <div className="flex flex-col gap-2">
          <CheckProgress done={done} total={total} className="w-full" />
          <p role="status" className="text-body tabular-nums text-[color:var(--color-text-tertiary)]">{improve(kind === 'paused' ? 'status.paused' : 'status.checking', { done, total })}</p>
        </div>
      ) : (
        <ul data-testid="harness-start-patterns" className="grid grid-cols-4 gap-x-4 gap-y-5 @min-[54rem]/harness:grid-cols-7">
          {HARNESS_IMPROVE_KINDS.map((kind) => (
            <li key={kind} className="flex min-w-0 flex-col gap-2.5 text-body text-[color:var(--color-text-secondary)]">
              <span aria-hidden className="h-5.5 rounded-card border border-dashed border-[color:var(--color-border-strong)]" />
              <span className="text-pretty">{kindTitle(improve, kind)}</span>
            </li>
          ))}
        </ul>
      )}
    >
      {running ? null : <Button variant="primary" size="md" data-testid="harness-start-check-now" onClick={onCheck}>{improve('action.checkNow')}</Button>}
      <Button variant="ghost" size="md" onClick={onOpen}>{t('improve.open')}</Button>
    </StartHeroFrame>
  );
}

/** The work pattern that cost the most in the last 7 days, drawn on its own share. */
export function PatternHero({ proposal, count, titleId, onReview }: { proposal: HarnessImproveProposal; count: number; titleId: string; onReview: () => void }) {
  const t = useTranslations('harnessStart');
  const improve = useTranslations('harnessImprove');
  const locale = useLocale();
  const { share } = proposal.cost;
  const unit = proposalUnit(proposal);
  return (
    <StartHeroFrame
      kind="pattern"
      titleId={titleId}
      title={t(`pattern.title.${unit}`, shareWords(improve, share, locale))}
      lead={problemText(improve, proposal.kind, proposal.problem, locale)}
      picture={
        <div data-testid="harness-start-share" className="flex flex-col gap-3">
          <span className="flex justify-between gap-6 text-body-lg tabular-nums text-[color:var(--color-text-primary)]">
            <span>{shareText(improve, share, locale)}</span>
            {share < 1 ? <span className="text-[color:var(--color-text-tertiary)]">{t('pattern.rest')}</span> : null}
          </span>
          <span aria-hidden className="flex h-6 items-center gap-2">
            <span className="h-full min-w-1.5 shrink-0 rounded-full bg-[color:var(--color-text-primary)]" style={{ width: `${Math.min(share, 1) * 100}%` }} />
            <span className="h-0.75 min-w-0 flex-1 rounded-full bg-[color:var(--color-border-strong)]" />
          </span>
          <span className="text-body text-[color:var(--color-text-tertiary)]">{t(`pattern.whole.${unit}`)}</span>
        </div>
      }
    >
      <Button variant="primary" size="md" data-testid="harness-start-review" onClick={onReview}>{t('improve.review', { count })}</Button>
    </StartHeroFrame>
  );
}

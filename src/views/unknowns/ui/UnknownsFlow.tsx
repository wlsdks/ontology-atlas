import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { RollingCount } from '@/features/work-run';
import { cn } from '@/shared/lib/cn';
import { WorkProgress } from '@/shared/motion/status-glyphs/WorkProgress';
import { Button } from '@/shared/ui';

import type { TurnDifference } from '../model/turn-difference';
import type { UnknownFigure } from '../model/unknown-figures';

const FIGURE_LABEL = { unread: 'figureUnread', needsRun: 'figureNeedsRun', forYou: 'figureForYou' } as const;
const FIGURE_WHY = { unread: 'figureUnreadWhy', needsRun: 'figureNeedsRunWhy', forYou: 'figureForYouWhy' } as const;

export interface SettleAction {
  /** Rows the next check takes; 0 when none can be sent. */
  count: number;
  /** Why the check cannot start now, or `null`. */
  blockedReason: string | null;
  onPress: () => void;
  /** What the last check in this folder did, until the next one or a folder change. */
  lastCheck: TurnDifference | null;
}

export interface CopyAction {
  count: number;
  onPress: () => void;
  /** What the last answer or result turn left, said where its line was listed. */
  outcome: string | null;
}

/**
 * The screen's one drawing: lines enter as Not read yet, the agent reads the code along the path,
 * and two outcomes leave at its end. Each step selects its list, and carries the action that works
 * on it with the sentence saying what that action does. Beside the list and detail it is a strip;
 * when the page is wide it stands as a column, the path running down.
 */
export function UnknownsFlow({
  counts,
  selected,
  onSelect,
  running,
  settle,
  copy,
}: {
  counts: Record<UnknownFigure, number>;
  selected: UnknownFigure;
  onSelect: (figure: UnknownFigure) => void;
  running: boolean;
  settle: SettleAction;
  copy: CopyAction;
}) {
  const t = useTranslations('unknowns');
  const step = (id: UnknownFigure, action: ReactNode) => (
    <section
      data-testid={`unknowns-step-${id}`}
      data-selected={selected === id || undefined}
      className={cn(
        'flex min-w-0 flex-col gap-3 rounded-panel border p-[var(--card-pad)] transition-colors',
        selected === id
          ? 'border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-2)]'
          : 'border-[color:var(--color-overlay-2)] bg-[color:var(--color-panel)]',
      )}
    >
      <button
        type="button"
        data-testid={`unknowns-figure-${id}`}
        data-count={counts[id]}
        aria-pressed={selected === id}
        onClick={() => onSelect(id)}
        className={cn(
          'atlas-touch-floor -m-2 flex min-w-0 flex-col items-start gap-1 rounded-chip p-2 text-left',
          'hover:bg-[color:var(--color-overlay-1)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
        )}
      >
        <span className="flex min-w-0 items-baseline gap-2.5">
          <RollingCount
            value={counts[id]}
            className="text-display leading-display-tight font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-text-primary)]"
          />
          <span className={cn('min-w-0 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)]', selected === id ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>
            {t(FIGURE_LABEL[id])}
          </span>
        </span>
        <span className="text-body leading-body text-[color:var(--color-text-tertiary)]">{t(FIGURE_WHY[id])}</span>
      </button>
      {action}
    </section>
  );

  const note = 'text-label leading-label text-[color:var(--color-text-tertiary)]';
  const settleAction = counts.unread > 0 ? (
    <div className="flex min-w-0 flex-col gap-2">
      {settle.count > 0 || settle.blockedReason ? (
        <Button
          size="sm"
          data-testid="unknowns-settle"
          disabled={settle.blockedReason !== null || settle.count === 0}
          aria-describedby={settle.blockedReason ? 'unknowns-settle-blocked' : 'unknowns-settle-scope'}
          onClick={settle.onPress}
          className="atlas-touch-floor max-w-full self-start"
        >
          <span className="truncate">{t('settleNext', { count: settle.count })}</span>
        </Button>
      ) : (
        <p className={note}>{t('settleNone')}</p>
      )}
      {settle.blockedReason ? (
        <p id="unknowns-settle-blocked" className="text-label leading-label text-[color:var(--color-text-secondary)]">{settle.blockedReason}</p>
      ) : null}
      <p id="unknowns-settle-scope" data-testid="unknowns-settle-scope" className={note}>{t('settleWhat')}</p>
      <p data-testid="unknowns-transfer" className={note}>{t('transfer')}</p>
    </div>
  ) : null;
  const lastCheck = settle.lastCheck ? (
    <p data-testid="unknowns-after-turn" role="status" className="text-body leading-body text-[color:var(--color-text-secondary)]">
      {t('afterTurn', { ...settle.lastCheck })}
    </p>
  ) : null;

  const copyAction = copy.count > 0 || copy.outcome ? (
    <div className="flex min-w-0 flex-col gap-2">
      {copy.count > 0 ? (
        <>
          <Button
            variant="outline"
            size="sm"
            data-testid="unknowns-copy-questions"
            aria-describedby="unknowns-copy-what"
            onClick={copy.onPress}
            className="atlas-touch-floor max-w-full self-start"
          >
            <span className="truncate">{t('copyQuestions', { count: copy.count })}</span>
          </Button>
          <p id="unknowns-copy-what" className={note}>{t('copyWhat')}</p>
        </>
      ) : null}
      {copy.outcome ? (
        <p data-testid="unknowns-answer-outcome" role="status" className="text-body leading-body text-[color:var(--color-text-secondary)]">{copy.outcome}</p>
      ) : null}
    </div>
  ) : null;

  return (
    <div
      role="group"
      aria-label={t('title')}
      data-testid="unknowns-band"
      data-running={running || undefined}
      className="grid min-w-0 gap-y-3 @[44rem]/unknowns:grid-cols-[minmax(0,1.25fr)_5rem_minmax(0,1fr)] @[72rem]/unknowns:grid-cols-1 @[72rem]/unknowns:gap-y-0"
    >
      <div className="flex min-w-0 flex-col gap-3">
        {step('unread', settleAction)}
        {lastCheck}
      </div>
      <FlowPath running={running} label={t('flowReads')} working={t('turnRunning')} />
      <div className="flex min-w-0 flex-col gap-3 @[72rem]/unknowns:pl-6">
        <FlowBranch>{step('needsRun', null)}</FlowBranch>
        <FlowBranch>{step('forYou', copyAction)}</FlowBranch>
      </div>
    </div>
  );
}

/**
 * One outcome on the path. In the column the path runs down the left: a segment beside each step,
 * through the gap to the next, and a stub into the step's figure; the last segment ends at its stub.
 */
function FlowBranch({ children }: { children: ReactNode }) {
  return (
    <div
      className={cn(
        'relative min-w-0',
        "@[72rem]/unknowns:before:absolute @[72rem]/unknowns:before:top-11 @[72rem]/unknowns:before:-left-4 @[72rem]/unknowns:before:h-px @[72rem]/unknowns:before:w-4 @[72rem]/unknowns:before:bg-[color:var(--color-border-strong)] @[72rem]/unknowns:before:content-['']",
        "@[72rem]/unknowns:after:absolute @[72rem]/unknowns:after:top-0 @[72rem]/unknowns:after:-bottom-3 @[72rem]/unknowns:after:-left-4 @[72rem]/unknowns:after:w-px @[72rem]/unknowns:after:bg-[color:var(--color-border-strong)] @[72rem]/unknowns:after:content-['']",
        '@[72rem]/unknowns:last:after:bottom-auto @[72rem]/unknowns:last:after:h-11',
      )}
    >
      {children}
    </div>
  );
}

/** What happens between the steps: the agent reads the code, and while a turn runs, the path shows it. */
function FlowPath({ running, label, working }: { running: boolean; label: string; working: string }) {
  return (
    <div className={cn('relative min-w-0 @[44rem]/unknowns:block @[72rem]/unknowns:flex @[72rem]/unknowns:min-h-14 @[72rem]/unknowns:items-center @[72rem]/unknowns:pl-6', !running && 'hidden')}>
      {/* The strip's fork: one line leaves the first step and splits toward the two outcomes. */}
      <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 hidden h-full w-full overflow-visible @[44rem]/unknowns:block @[72rem]/unknowns:hidden">
        <path
          d="M0 50 H30 C60 50 60 22 100 22 M30 50 C60 50 60 78 100 78"
          fill="none"
          stroke="var(--color-border-strong)"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {/* The column's path: a line down from the first step, the reading named beside it. */}
      <span aria-hidden className="hidden @[72rem]/unknowns:absolute @[72rem]/unknowns:inset-y-0 @[72rem]/unknowns:left-2 @[72rem]/unknowns:block @[72rem]/unknowns:w-px @[72rem]/unknowns:bg-[color:var(--color-border-strong)]" />
      {running ? (
        <div data-testid="unknowns-band-working" className="@[44rem]/unknowns:absolute @[44rem]/unknowns:top-1/2 @[44rem]/unknowns:left-0 @[44rem]/unknowns:w-[30%] @[44rem]/unknowns:-translate-y-1/2 @[72rem]/unknowns:static @[72rem]/unknowns:w-full @[72rem]/unknowns:translate-y-0">
          <WorkProgress phase="running" done={0} total={null} label={working} />
        </div>
      ) : (
        <span aria-hidden className="hidden text-label leading-label text-[color:var(--color-text-tertiary)] @[72rem]/unknowns:block">{label}</span>
      )}
    </div>
  );
}

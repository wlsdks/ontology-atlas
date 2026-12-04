import { ArrowLeftRight, Target } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { ChartGoal } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { isLit, samePress } from '../../model/chart-press';
import { capGoalStrip, goalStrip } from '../../model/goal-strip';
import { DIMMED, FADE, useChartPress } from './chart-press-context';
import { StanceGlyph } from './StanceMark';

/** At most this many stance shapes per side on a goal; more are counted. */
const TALLY_SHAPES = 3;

/** One shape per seat or room that takes the stance, so the count of shapes is the count of them. */
function Tally({ count, stance }: { count: number; stance: 'wants' | 'opposes' }) {
  const t = useTranslations('organization');
  if (count === 0) return null;
  return (
    <span aria-hidden title={t(`chart.tally.${stance}`, { count })} className="inline-flex flex-none items-center gap-0.5">
      {Array.from({ length: Math.min(count, TALLY_SHAPES) }, (_, index) => <StanceGlyph key={index} mark={{ stance, secondhand: false }} />)}
      {count > TALLY_SHAPES ? <span className="text-caption leading-caption tabular-nums text-[color:var(--color-text-tertiary)]">+{count - TALLY_SHAPES}</span> : null}
    </span>
  );
}

function GoalChip({ goal, pulled }: { goal: ChartGoal; pulled: boolean }) {
  const t = useTranslations('organization');
  const { light, press } = useChartPress();
  const pressed = samePress(light?.press ?? null, { kind: 'goal', slug: goal.slug });
  const lit = isLit(light, goal.slug);
  const name = [
    goal.title,
    ...(goal.wantedBy.length > 0 ? [`${t('chart.stances.wants')} ${goal.wantedBy.length}`] : []),
    ...(goal.opposedBy.length > 0 ? [`${t('chart.stances.opposes')} ${goal.opposedBy.length}`] : []),
    ...(goal.differs ? [t('chart.legend.differs')] : []),
  ].join(' · ');
  return (
    <button
      type="button"
      data-chart-item
      data-testid="organization-chart-goal"
      data-chart-place={goal.slug}
      data-lit={light ? lit : undefined}
      aria-pressed={pressed}
      aria-label={name}
      title={goal.title}
      onClick={() => press({ kind: 'goal', slug: goal.slug })}
      className={cn(
        'inline-flex h-7 min-w-0 max-w-[20rem] items-center gap-2 rounded-chip border px-2.5 text-label leading-label',
        FADE,
        pressed
          ? 'border-[color:var(--color-text-primary)] bg-[color:var(--color-overlay-3)] font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]'
          : pulled
            ? 'border-[color:var(--color-organization-tension-a42)] bg-[color:var(--color-organization-tension-a12)] text-[color:var(--color-text-primary)] hover:border-[color:var(--color-organization-tension)]'
            : 'border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] text-[color:var(--color-text-secondary)] hover:border-[color:var(--color-border-strong)]',
        !lit && DIMMED,
      )}
    >
      <Tally count={goal.wantedBy.length} stance="wants" />
      <Tally count={goal.opposedBy.length} stance="opposes" />
      {goal.differs ? <span aria-hidden className="flex-none font-[var(--font-weight-strong)] text-[color:var(--color-organization-tension)]">≠</span> : null}
      <span className="min-w-0 truncate">{goal.title}</span>
    </button>
  );
}

/**
 * The goals that carry tension along the top: two that pull against each other side by side with
 * the pull drawn between them, at most eight, then one chip counting the rest. The count first and
 * that chip both open every goal in the panel.
 */
export function GoalStrip({ goals, allGoalsOpen, onAllGoals }: { goals: readonly ChartGoal[]; allGoalsOpen: boolean; onAllGoals: () => void }) {
  const t = useTranslations('organization');
  const { shown, more } = capGoalStrip(goalStrip(goals));
  if (goals.length === 0) return null;
  return (
    <div role="group" aria-label={t('chart.goals')} data-chart-region="goals" data-testid="organization-chart-goals" className="flex min-w-0 flex-wrap items-center gap-2">
      <button
        type="button"
        data-chart-item
        data-testid="organization-chart-goals-count"
        aria-pressed={allGoalsOpen}
        onClick={onAllGoals}
        className={cn(
          'inline-flex h-7 flex-none items-center gap-1.5 rounded-chip px-2 text-label leading-label tabular-nums hover:bg-[color:var(--color-overlay-2)]',
          allGoalsOpen ? 'bg-[color:var(--color-overlay-3)] text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]',
        )}
      >
        <Target size={13} strokeWidth={1.75} aria-hidden className="flex-none" />
        {t('chart.goalsCount', { count: goals.length })}
      </button>
      {shown.map((item) => item.kind === 'goal' ? (
        <GoalChip key={item.goal.slug} goal={item.goal} pulled={false} />
      ) : (
        <span key={`${item.left.slug}\u0000${item.right.slug}`} data-testid="organization-chart-goal-pull" className="inline-flex min-w-0 items-center gap-1">
          <GoalChip goal={item.left} pulled />
          <ArrowLeftRight size={16} strokeWidth={2} aria-hidden className="flex-none text-[color:var(--color-organization-tension)]" />
          <GoalChip goal={item.right} pulled />
        </span>
      ))}
      {more > 0 ? (
        <button
          type="button"
          data-chart-item
          data-testid="organization-chart-goals-more"
          aria-pressed={allGoalsOpen}
          aria-label={t('chart.moreGoals', { count: more })}
          title={t('chart.moreGoals', { count: more })}
          onClick={onAllGoals}
          className={cn(
            'inline-flex h-7 flex-none items-center rounded-chip border border-dashed px-2.5 text-label leading-label tabular-nums hover:border-[color:var(--color-border-strong)]',
            allGoalsOpen ? 'border-[color:var(--color-text-primary)] bg-[color:var(--color-overlay-3)] text-[color:var(--color-text-primary)]' : 'border-[color:var(--color-border-soft)] text-[color:var(--color-text-secondary)]',
          )}
        >
          +{more}
        </button>
      ) : null}
    </div>
  );
}

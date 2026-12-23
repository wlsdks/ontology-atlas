import type { KeyboardEvent } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui/control-class';
import type { OrganizationMeasures } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { keyAfterPress, listedMeasures, measureKey } from '../model/measure-selection';
import { SparkChart, VerdictMark, verdictWordKey } from '@/widgets/organization-measure';

const ROW = cn(
  'grid h-16 w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] grid-rows-2 items-center gap-x-3 rounded-card border px-3 text-left transition-colors',
  'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
);
// A row at rest already stands on its own surface, so it reads as something to press before the pointer reaches it.
const ROW_IDLE = 'border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] hover:bg-[color:var(--color-overlay-2)]';
const ROW_SELECTED = 'border-[color:var(--color-text-primary)] bg-[color:var(--color-overlay-2)]';
const GROUP_TITLE = 'truncate px-3 pb-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]';

/**
 * The left list: the measures under their goal's title, each row its name, a small run chart, the
 * latest value and the verdict; then the goals without a measure, by title, each with the action
 * that gives it its first one. Every row of a group is the same height. The arrow keys, Home and End move the selection, and the focus with it.
 */
export function MeasureList({ measures, selected, onSelect, onAddMeasure, today, amount }: {
  measures: OrganizationMeasures;
  selected: string | null;
  onSelect: (key: string) => void;
  /** Opens the form that adds a first measure to a goal; absent while no folder can be written. */
  onAddMeasure?: (goal: { slug: string; title: string }) => void;
  today: string;
  /** A value with the measure's unit. */
  amount: (value: number, unit: string | null) => string;
}) {
  const t = useTranslations('organization.measures');
  const listed = listedMeasures(measures);
  const move = (event: KeyboardEvent<HTMLElement>) => {
    const next = keyAfterPress(listed, selected, event.key);
    if (next === null) return;
    event.preventDefault();
    onSelect(next);
    const rows = event.currentTarget.querySelectorAll<HTMLElement>('[data-testid="measure-row"]');
    [...rows].find((row) => row.dataset.key === next)?.focus();
  };
  return (
    <div data-testid="measure-list" onKeyDown={move} className="flex min-w-0 flex-col gap-5">
      {measures.goals.filter((goal) => goal.measures.length > 0).map((goal) => (
        <section key={goal.slug} aria-label={goal.title} className="flex min-w-0 flex-col">
          <h2 data-testid="measure-goal-title" className={GROUP_TITLE}>{goal.title}</h2>
          <ul className="flex min-w-0 flex-col gap-1.5">
            {goal.measures.map((measure) => {
              const key = measureKey(goal.slug, measure.name);
              const latest = measure.readings.at(-1);
              return (
                <li key={key} className="min-w-0">
                  <button
                    type="button"
                    data-testid="measure-row"
                    data-key={key}
                    data-verdict={measure.verdict.kind}
                    aria-current={key === selected ? 'true' : undefined}
                    onClick={() => onSelect(key)}
                    className={cn(ROW, key === selected ? ROW_SELECTED : ROW_IDLE)}
                  >
                    <span className="min-w-0 truncate text-body leading-body text-[color:var(--color-text-primary)]">{measure.name}</span>
                    <span className="flex justify-end"><SparkChart measure={measure} today={today} /></span>
                    <span data-testid="measure-row-latest" className="min-w-0 truncate text-label leading-label tabular-nums text-[color:var(--color-text-secondary)]">
                      {latest ? amount(latest.value, measure.unit) : ''}
                    </span>
                    <span className="flex min-w-0 justify-end text-label leading-label"><VerdictMark kind={measure.verdict.kind} word={verdictWordKey(measure)} size={12} /></span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {measures.goalsWithout.length > 0 ? (
        <section data-testid="measure-goals-without" aria-label={t('goalsWithout')} className="flex min-w-0 flex-col">
          <h2 className={GROUP_TITLE}>{t('goalsWithout')}</h2>
          <ul className="flex min-w-0 flex-col">
            {measures.goalsWithout.map((goal) => (
              <li key={goal.slug} className="flex h-11 min-w-0 items-center justify-between gap-3 px-3">
                <span className="min-w-0 truncate text-body leading-body text-[color:var(--color-text-secondary)]">{goal.title}</span>
                <button
                  type="button"
                  disabled={!onAddMeasure}
                  aria-haspopup="dialog"
                  aria-label={t('addValue.titleNew', { goal: goal.title })}
                  data-testid="measure-goal-add"
                  onClick={() => onAddMeasure?.({ slug: goal.slug, title: goal.title })}
                  className={cn(controlClass({ shape: 'link', size: 'sm', tone: 'accent' }), 'flex-none')}
                >
                  {t('addValue.newButton')}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

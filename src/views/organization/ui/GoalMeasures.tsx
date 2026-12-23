import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { OrganizationMeasure } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { Link } from '@/shared/ui/routing/link';
import { amountText, SparkChart, useMeasureFormat, VerdictMark, verdictWordKey, type MeasuresTranslate } from '@/widgets/organization-measure';

import { latestReading } from '../model/goal-measures';

const ROW = cn(
  'grid h-16 w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] grid-rows-2 items-center gap-x-4 rounded-chip px-2.5 text-left transition-colors',
  'hover:bg-[color:var(--color-overlay-1)]',
  'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
);
const SECOND_LINE = 'min-w-0 truncate text-label leading-label tabular-nums text-[color:var(--color-text-secondary)]';

/**
 * A goal's measures under what the goal says, their text on the detail's own start line (the
 * section's edge and inset plus a row's inset equal a relation block's), one row each as Measures
 * lists them: the name and a
 * small run chart, then the latest value with its day, the target, and the verdict's mark and word.
 * A row opens Measures on that measure. A goal with no measure shows nothing.
 */
export function GoalMeasures({ goal, measures, today }: { goal: string; measures: readonly OrganizationMeasure[]; today: string }) {
  const t = useTranslations('organization');
  const tMeasures = useTranslations('organization.measures') as unknown as MeasuresTranslate;
  const format = useMeasureFormat();
  if (measures.length === 0) return null;
  return (
    <section data-testid="organization-goal-measures" aria-labelledby="organization-goal-measures-title" className="flex min-w-0 flex-col gap-1 border border-transparent px-0.5">
      <h3 id="organization-goal-measures-title" className="px-2.5 text-label font-[var(--font-weight-strong)] text-[color:var(--color-text-secondary)]">
        {t('measures.title')}
      </h3>
      <ul className="flex min-w-0 flex-col gap-1">
        {measures.map((measure) => {
          const latest = latestReading(measure);
          const amount = (value: number) => amountText(tMeasures, format, value, measure.unit);
          const target = measure.target
            ? t(measure.target.bound === 'at_least' ? 'measures.targetAtLeast' : 'measures.targetAtMost', { amount: amount(measure.target.value) })
            : null;
          return (
            <li key={measure.name} className="min-w-0">
              <Link
                to="/$locale/measures/"
                search={{ goal, measure: measure.name }}
                data-testid="organization-goal-measure"
                data-measure={measure.name}
                data-verdict={measure.verdict.kind}
                className={ROW}
              >
                <span className="min-w-0 truncate text-body leading-body text-[color:var(--color-text-primary)]">{measure.name}</span>
                <span className="flex justify-end"><SparkChart measure={measure} today={today} /></span>
                <span data-testid="organization-goal-measure-latest" className={SECOND_LINE}>
                  {[latest ? t('measures.valueOn', { amount: amount(latest.value), date: format.date(latest.when) }) : null, target].filter(Boolean).join(' · ')}
                </span>
                <span className="flex min-w-0 justify-end text-label leading-label"><VerdictMark kind={measure.verdict.kind} word={verdictWordKey(measure)} size={12} /></span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

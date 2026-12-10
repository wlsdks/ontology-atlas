import { useTranslations } from 'use-intl';
import { waitInkOf, type WaitAge } from '@/shared/lib/work-status/signals/wait-ages';
import { AgeFigure, ageParts } from '@/shared/ui/measure';

const COUNT_CLASS =
  'font-[var(--font-weight-emphasis)] text-[color:var(--color-status-warning)] underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
const OLDEST_CLASS = 'text-[color:var(--color-text-tertiary)]';

/**
 * The header's waits: how many agents wait for the person, and the longest wait's age, amber from
 * its first second and in the act colour from 30 minutes, "about" when the screen did not watch all
 * of it. Nothing while none waits.
 */
export function WaitingLine({ count, ages, title, onPoint }: { count: number; ages: readonly WaitAge[]; title: string; onPoint: () => void }) {
  const t = useTranslations('workStatus');
  if (count === 0) return null;
  const oldest = ages[0];
  const ageLabel = (wait: WaitAge) => {
    const { hours, minutes } = ageParts(wait.minutes);
    const age = hours > 0 ? t('age.hours', { hours, minutes }) : t('age.minutes', { minutes });
    return wait.about ? t('age.about', { age }) : age;
  };
  return (
    <span data-testid="work-status-waiting-line">
      {' · '}
      <button type="button" data-testid="work-status-alert-waiting" title={title} onClick={onPoint} className={COUNT_CLASS}>
        {t('header.waiting', { count })}
      </button>
      {oldest ? (
        <span data-testid="work-status-waiting-oldest" className={OLDEST_CLASS}>
          {' · '}
          {t.rich('waits.oldest', {
            age: ageLabel(oldest),
            figure: () => <AgeFigure minutes={oldest.minutes} tone={waitInkOf(oldest.minutes)} label={ageLabel(oldest)} />,
          })}
        </span>
      ) : null}
    </span>
  );
}

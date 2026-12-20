import { useTranslations } from 'use-intl';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { Link } from '@/shared/ui/routing/link';
import { waitInkOf, type WaitAge } from '@/shared/lib/work-status/signals/wait-ages';
import { AgeFigure, ageParts } from '@/shared/ui/measure';

const COUNT_CLASS =
  'font-[var(--font-weight-emphasis)] text-[color:var(--color-status-warning)] underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
const OLDEST_CLASS = 'text-[color:var(--color-text-tertiary)]';

/**
 * The header's waits: how many agents need the person's input, named in the Needs input tile's own
 * words and opening that screen, since Agents keeps no list of waits of its own; then the longest
 * wait's age, amber from its first second and in the act colour from 30 minutes, "about" when the
 * screen did not watch all of it, and "under a minute" for less. Nothing while none waits.
 */
export function WaitingLine({ count, ages }: { count: number; ages: readonly WaitAge[] }) {
  const t = useTranslations('workStatus');
  if (count === 0) return null;
  const oldest = ages[0];
  // Under a minute reads as Needs input says it, never "0 min" nor "about" it.
  const ageLabel = (wait: WaitAge) => {
    if (wait.minutes < 1) return t('age.underMinute');
    const { hours, minutes } = ageParts(wait.minutes);
    const age = hours > 0 ? t('age.hours', { hours, minutes }) : t('age.minutes', { minutes });
    return wait.about ? t('age.about', { age }) : age;
  };
  return (
    <span data-testid="work-status-waiting-line">
      {' · '}
      <Link {...DESTINATION_ADDRESS.forYou} data-testid="work-status-alert-waiting" className={COUNT_CLASS}>
        {t('header.waiting', { count })}
      </Link>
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

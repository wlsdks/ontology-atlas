import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

import { findArrivalSentence, type FindArrival } from '../model/find-arrival';

/** The one sentence a finished find turn ends on, and the questions it asked as a count that opens Organization. */
export function FindArrivalLine({ arrival }: { arrival: FindArrival }) {
  const t = useTranslations('organization');
  const sentence = findArrivalSentence(arrival);
  const words = sentence === 'measures'
    ? t('measures.foundMeasures', { measures: arrival.measures, goals: arrival.goals })
    : sentence === 'values'
      ? t('measures.foundValues', { values: arrival.values, goals: arrival.goals })
      : t('measures.foundNothing');
  return (
    <p data-testid="measures-arrival" data-arrival={sentence} role="status" className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-body leading-body text-[color:var(--color-text-secondary)]">
      <span>{words}</span>
      {arrival.questions > 0 ? (
        <Link
          to="/$locale/organization/"
          data-testid="measures-arrival-questions"
          className={cn(controlClass({ shape: 'link', size: 'md', tone: 'accent', hoverInk: 'strong' }), 'atlas-touch-floor tabular-nums')}
        >
          {t('measures.questionsAsked', { count: arrival.questions })}
        </Link>
      ) : null}
    </p>
  );
}

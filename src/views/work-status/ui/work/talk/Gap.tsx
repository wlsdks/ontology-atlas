import { useContext } from 'react';
import { useTranslations } from 'use-intl';

import { useClockTime } from '@/shared/lib/locale-text/use-clock-time';

import { GapClock } from './gap-clock';
import { useMissingKeys } from './past-talk';

/** A part of the conversation that nobody heard. */
export function Gap({ from, to }: { from: string | null; to: string | null }) {
  const missing = useMissingKeys();
  const t = useTranslations('workStatus.conversation');
  const clock = useClockTime(useContext(GapClock));
  const [start, end] = [from, to].map((moment) => (moment === null ? null : clock(Date.parse(moment))));
  const time = end ?? start;
  return (
    <p data-testid="talk-gap" className="flex items-center gap-3 py-1 text-body leading-body text-[color:var(--color-text-secondary)]">
      <span>{start && end && start !== end ? t(missing.gap, { from: start, to: end }) : time ? t(missing.gapAround, { time }) : t(missing.earlier)}</span>
      <span aria-hidden className="min-w-0 flex-1 border-t border-dashed border-[color:var(--color-border-strong)]" />
    </p>
  );
}

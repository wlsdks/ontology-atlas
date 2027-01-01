import { memo, useMemo } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import type { PictureLayout } from '../../../model/relations/picture/layout';
import { rulerLabels, type RulerLabel } from '../../../model/relations/picture/ruler-labels';

export const NOW_ABOVE_PX = 22;
const RULE = 'absolute h-px';

interface RulerProps {
  layout: PictureLayout;
  /** The picture ends at the line of now. */
  isNow: boolean;
  /** So many tickets have several in an hour, and parts of a day say too little. */
  byHour: boolean;
}

function useRulerLabels(layout: PictureLayout, byHour: boolean): RulerLabel[] {
  return useMemo(
    () => rulerLabels({ tickets: layout.tickets.map(({ ticket }) => ticket), clock: layout.clock, topMs: layout.topMs, nowPx: layout.nowPx, byHour }),
    [layout, byHour],
  );
}

/** Where each day begins, across the picture and under the tickets. */
export const DayRules = memo(function DayRules({ layout, isNow, byHour }: RulerProps) {
  const labels = useRulerLabels(layout, byHour);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0">
      {isNow ? <span className={cn(RULE, 'inset-x-0 left-6 right-5 bg-[color:var(--color-border-strong)]')} style={{ top: layout.nowPx }} /> : null}
      {labels.map((label) => (label.kind === 'day' && label.rulePx !== null ? <span key={label.atMs} className={cn(RULE, 'left-6 right-5 bg-[color:var(--color-border-soft)]')} style={{ top: label.rulePx }} /> : null))}
    </div>
  );
});

/** The clock at the left: a label for a day, and within it the parts of the day or the hours. */
export const Ruler = memo(function Ruler({ layout, isNow, byHour, clockNow, isHeld }: RulerProps & { clockNow: string; isHeld: boolean }) {
  const t = useTranslations('tickets.relations.picture');
  const format = useFormatter();
  const labels = useRulerLabels(layout, byHour);
  const hour = (atMs: number) => format.dateTime(atMs, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return (
    <div aria-hidden data-testid="tickets-ruler" className="pointer-events-none sticky left-0 z-10 h-0 w-24">
      <div className={cn('relative w-24', isHeld && 'bg-[color:var(--color-canvas)]')} style={{ height: layout.height }}>
        {isNow ? <span className="absolute left-6 whitespace-nowrap text-label font-[var(--font-weight-emphasis)] tabular-nums text-[color:var(--color-text-primary)]" style={{ top: layout.nowPx - NOW_ABOVE_PX }}>{t('now', { time: clockNow })}</span> : null}
        {labels.map((label) =>
          label.kind === 'day' ? (
            <span key={`day ${label.atMs}`} data-label="day" className="absolute left-6 whitespace-nowrap text-body font-[var(--font-weight-emphasis)] tabular-nums text-[color:var(--color-text-primary)]" style={{ top: label.y }}>{format.dateTime(label.atMs, { month: 'short', day: 'numeric' })}</span>
          ) : (
            <span key={`${label.kind} ${label.y}`} data-label={label.kind} className="absolute left-6 whitespace-nowrap text-label tabular-nums text-[color:var(--color-text-quaternary)]" style={{ top: label.y }}>{label.kind === 'hour' ? hour(label.atMs) : t(`part.${label.part}`)}</span>
          ),
        )}
      </div>
    </div>
  );
});

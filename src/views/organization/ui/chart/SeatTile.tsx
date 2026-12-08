import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { ChartSeat } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { isLit, samePress } from '../../model/chart-press';
import { DIMMED, FADE, HATCH, useChartPress } from './chart-press-context';
import { HoldingMarks } from './HoldingMarks';
import { StanceMark } from './StanceMark';

/** `Ended {date}`, or `Ended, date unknown` for an `ended` that names no day. */
export function useEndedWords() {
  const t = useTranslations('organization');
  return (ended: string) => (ended === 'unknown' ? t('chart.endedUnknown') : t('chart.ended', { date: ended }));
}

/** The past-due dot and the most days late with their unit; red, and a dot, so it never rests on colour alone. */
export function PastDueMark({ days, className }: { days: number; className?: string }) {
  const t = useTranslations('organization');
  const name = t('chart.daysPastDue', { days });
  return (
    <span role="img" aria-label={name} title={name} data-testid="organization-chart-past-due" className={cn('inline-flex flex-none items-center gap-1 text-caption leading-caption tabular-nums text-[color:var(--color-organization-past-due)]', className)}>
      <span aria-hidden className="size-1.5 rounded-full bg-[color:var(--color-organization-past-due)]" />
      <span aria-hidden>{t('chart.pastDueDays', { days })}</span>
    </span>
  );
}

/** The open questions that name a seat: a dotted ring around a question mark, and their count. */
export function AskMark({ count }: { count: number }) {
  const t = useTranslations('organization');
  const name = t('chart.toAsk', { count });
  return (
    <span role="img" aria-label={name} title={name} className="inline-flex flex-none items-center gap-1 text-caption leading-caption tabular-nums text-[color:var(--color-text-tertiary)]">
      <span aria-hidden className="inline-flex size-3.5 items-center justify-center rounded-full border border-dotted border-[color:var(--color-text-tertiary)]">?</span>
      <span aria-hidden>{count}</span>
    </span>
  );
}

/**
 * A seat at its desk: its title and its holder's name, the open questions that name it and its
 * past-due mark at the right, and what it holds below. No holder on file is a dashed outline alone; an
 * ended seat is hatched and struck.
 */
export function SeatTile({ seat }: { seat: ChartSeat }) {
  const t = useTranslations('organization');
  const endedWords = useEndedWords();
  const { light, press } = useChartPress();
  const pressed = samePress(light?.press ?? null, { kind: 'seat', slug: seat.slug });
  const holder = light?.holders.get(seat.slug);
  const stance = light?.stances.get(seat.slug);
  const noHolder = seat.holder === null && seat.ended === null;
  const seatPress = { kind: 'seat', slug: seat.slug } as const;
  const status = seat.ended !== null ? endedWords(seat.ended) : seat.holder ?? t('chart.noHolder');
  return (
    <div
      data-testid="organization-chart-seat"
      data-chart-place={seat.slug}
      data-chart-anchor={`place:${seat.slug}`}
      data-pressed={pressed || undefined}
      data-lit={light ? isLit(light, seat.slug) : undefined}
      className={cn(
        'relative flex w-full min-w-0 flex-col gap-1.5 rounded-card border bg-[color:var(--color-elevated)] px-2.5 pt-2 pb-2.5',
        FADE,
        noHolder || seat.ended !== null ? 'border-dashed border-[color:var(--color-border-strong)]' : 'border-[color:var(--color-border-soft)]',
        seat.ended !== null && cn('bg-[color:var(--color-panel)]', HATCH),
        noHolder && 'bg-[color:var(--color-panel)]',
        !isLit(light, seat.slug) && DIMMED,
        pressed && 'outline-2 outline-offset-1 outline-[color:var(--color-text-primary)] outline-solid',
        holder === 'standing' && 'outline-1 outline-offset-1 outline-[color:var(--color-text-secondary)] outline-solid',
        holder === 'paperOnly' && 'outline-2 outline-offset-1 outline-[color:var(--color-text-tertiary)] outline-dotted',
        stance?.stance === 'wantsPulling' && 'outline-2 outline-offset-1 outline-[color:var(--color-organization-tension)] outline-solid',
      )}
    >
      <button
        type="button"
        data-chart-item
        data-testid="organization-chart-seat-press"
        aria-pressed={pressed}
        aria-label={[
          seat.title,
          status,
          ...(seat.ask > 0 ? [t('chart.toAsk', { count: seat.ask })] : []),
          ...(seat.pastDue ? [t('chart.daysPastDue', { days: seat.pastDue.daysLate })] : []),
        ].join(' · ')}
        onClick={() => press(seatPress)}
        className="-mx-1 -mt-0.5 flex min-w-0 flex-col items-stretch rounded-chip px-1 py-0.5 text-left hover:bg-[color:var(--color-overlay-1)]"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <span className={cn('min-w-0 flex-1 truncate text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]', seat.ended !== null && 'text-[color:var(--color-text-tertiary)] line-through')}>
            {seat.title}
          </span>
          {seat.pastDue ? <PastDueMark days={seat.pastDue.daysLate} /> : null}
          {seat.ask > 0 ? <AskMark count={seat.ask} /> : null}
        </span>
        {/* No holder is the dashed outline the legend names; its words stay in the label, so a held seat stands out. */}
        {noHolder ? null : (
          <span className={cn('min-w-0 truncate text-label leading-label', seat.ended === null ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]')}>
            {status}
          </span>
        )}
      </button>
      <HoldingMarks place={seat.slug} holds={seat.holds} placePress={seatPress} />
      {stance ? <StanceMark mark={stance} className="absolute -top-2 right-2" /> : null}
    </div>
  );
}

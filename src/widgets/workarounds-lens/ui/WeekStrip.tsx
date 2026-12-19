import { useRef, type KeyboardEvent } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { WorkaroundWeek } from '@/shared/lib/workarounds';
import { Chip } from '@/shared/ui';
import { cn } from '@/shared/lib/cn';

import { changeOver } from '../model/lens-model';
import { REPLAY_TOGGLE_ATTRIBUTE, type WeekReplay } from '../model/use-week-replay';

/** The strip always reads as twelve weeks; weeks not counted yet hold their place. */
const WEEKS = 12;

/**
 * Twelve equal weekly cells on one scale, the twelve weeks' largest. A cell opens its week; arrow
 * keys step; the replay walks them oldest first. `main` is the calm state's strip, the lens's
 * content: taller, under the count it shows and its change over eight weeks, with the first, the
 * last and the shown week's counts written above their bars.
 */
export function WeekStrip({
  weeks,
  scale,
  counting,
  replay,
  fixedWaiting,
  mergedFewer,
  historyStart,
  now,
  eightWeeksAgo,
  variant,
}: {
  weeks: readonly WorkaroundWeek[];
  scale: number;
  counting: boolean;
  replay: WeekReplay;
  fixedWaiting: number;
  mergedFewer: number;
  historyStart: string | null;
  /** The working tree's count. */
  now: number;
  eightWeeksAgo: number | null;
  variant: 'bar' | 'main';
}) {
  const t = useTranslations('topology.workarounds');
  const format = useFormatter();
  const cells = useRef<(HTMLButtonElement | null)[]>([]);
  const dateOf = (week: WorkaroundWeek) => format.dateTime(localDay(week.weekStart), { month: 'short', day: 'numeric' });
  const weekLabel = (week: WorkaroundWeek) => t('strip.week', { date: dateOf(week), count: week.total });
  const shownWeek = replay.shown === null ? null : (weeks[replay.shown] ?? null);
  const focusIndex = replay.shown ?? weeks.length - 1;
  const placeholders = counting ? Math.max(0, WEEKS - weeks.length) : 0;
  const main = variant === 'main';
  const change = changeOver(now, eightWeeksAgo);
  const labelled = (index: number) => index === 0 || index === weeks.length - 1 || index === replay.shown;

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const delta = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (delta === 0) return;
    event.preventDefault();
    const next = Math.min(weeks.length - 1, Math.max(0, index + delta));
    replay.show(next);
    cells.current[next]?.focus();
  };

  return (
    <section data-testid="workarounds-strip" data-variant={variant} data-replaying={replay.playing || undefined} className="flex flex-col gap-2">
      {main && weeks.length > 0 ? (
        <p aria-live="polite" className="flex flex-wrap items-baseline gap-x-2">
          <span data-testid="workarounds-strip-count" className="text-title font-[var(--font-weight-strong)] tabular-nums text-[color:var(--map-panel-text-primary)]">
            {shownWeek ? weekLabel(shownWeek) : t('chip', { count: now })}
          </span>
          {!shownWeek && change ? <span className="text-label text-[color:var(--map-panel-text-tertiary)]">{t('chipChange', change)}</span> : null}
        </p>
      ) : null}
      <div className="flex min-h-6 items-center gap-2">
        <h3 aria-live={main ? undefined : 'polite'} className="min-w-0 flex-1 truncate text-label text-[color:var(--map-panel-text-secondary)]">
          {shownWeek && !main ? weekLabel(shownWeek) : t('strip.title')}
        </h3>
        {!counting && weeks.length > 1 ? (
          <Chip
            size="sm"
            {...{ [REPLAY_TOGGLE_ATTRIBUTE]: '' }}
            data-testid="workarounds-replay"
            aria-pressed={replay.playing}
            onClick={replay.playing ? replay.stop : replay.start}
            className="shrink-0"
          >
            {replay.playing ? t('strip.stop') : t('strip.replay')}
          </Chip>
        ) : null}
      </div>
      <div role="group" aria-label={t('strip.title')} className={cn('grid grid-cols-12 items-end gap-1', main ? 'h-28' : 'h-10')}>
        {weeks.map((week, index) => {
          const isNow = !counting && index === weeks.length - 1;
          const selected = replay.shown === index;
          const fixed = isNow && fixedWaiting > 0 ? Math.min(fixedWaiting, week.total) : 0;
          return (
            <button
              key={week.weekStart}
              ref={(node) => {
                cells.current[index] = node;
              }}
              type="button"
              data-testid="workarounds-week"
              data-week={week.weekStart}
              data-selected={selected || undefined}
              aria-pressed={selected}
              aria-label={weekLabel(week)}
              tabIndex={index === focusIndex ? 0 : -1}
              onClick={() => replay.show(selected ? null : index)}
              onKeyDown={(event) => onKeyDown(event, index)}
              className="group flex h-full min-w-0 flex-col items-stretch justify-end gap-1 rounded-micro outline-offset-2"
            >
              {main ? (
                <span aria-hidden className="h-4 text-center font-mono text-caption tabular-nums text-[color:var(--map-panel-text-tertiary)]">
                  {labelled(index) ? format.number(week.total) : null}
                </span>
              ) : null}
              <span
                className={cn(
                  'relative block min-h-px w-full',
                  selected
                    ? 'bg-[color:var(--map-panel-text-primary)]'
                    : isNow
                      ? 'bg-[color:var(--map-panel-text-tertiary)] group-hover:bg-[color:var(--map-panel-text-secondary)]'
                      : 'bg-[color:var(--color-border-strong)] group-hover:bg-[color:var(--map-panel-text-quaternary)]',
                )}
                style={{ height: `${(week.total / scale) * 100}%` }}
              >
                {fixed > 0 ? (
                  <span
                    data-testid="workarounds-week-fixed"
                    className="absolute inset-x-0 top-0 block border border-dashed border-[color:var(--map-panel-text-primary)] bg-[color:var(--map-panel-surface)]"
                    style={{ height: `${(fixed / week.total) * 100}%` }}
                  />
                ) : null}
              </span>
            </button>
          );
        })}
        {Array.from({ length: placeholders }, (_, index) => (
          <span key={`waiting-${index}`} aria-hidden className="block h-px w-full bg-[color:var(--map-panel-divider)]" />
        ))}
      </div>
      {main && weeks.length > 0 ? (
        <div aria-hidden className="flex justify-between font-mono text-caption text-[color:var(--map-panel-text-quaternary)]">
          <span>{dateOf(weeks[0]!)}</span>
          <span>{dateOf(weeks[weeks.length - 1]!)}</span>
        </div>
      ) : null}
      {fixedWaiting > 0 || mergedFewer > 0 ? (
        <p className="text-right text-label text-[color:var(--map-panel-text-secondary)]">
          {fixedWaiting > 0 ? t('strip.fixed', { count: fixedWaiting }) : null}
          {fixedWaiting > 0 && mergedFewer > 0 ? ' · ' : null}
          {mergedFewer > 0 ? t('result.merged', { count: mergedFewer }) : null}
        </p>
      ) : null}
      <p className="text-caption leading-caption text-[color:var(--map-panel-text-quaternary)]">
        {historyStart && !counting && weeks.length < WEEKS
          ? `${t('strip.shortHistory', { date: format.dateTime(localDay(historyStart), { dateStyle: 'medium' }) })} `
          : null}
        {t('strip.countedWith')}
      </p>
    </section>
  );
}

/** A `YYYY-MM-DD` day at local midnight, the way Rust named the week. */
function localDay(day: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year!, (month ?? 1) - 1, date ?? 1);
}

import { useRef, type KeyboardEvent } from 'react';
import { RotateCcw, Square } from 'lucide-react';
import { useFormatter, useTranslations } from 'use-intl';

import type { WorkaroundWeek } from '@/shared/lib/workarounds';
import { Chip } from '@/shared/ui';
import { Tooltip } from '@/shared/ui/hints/tooltip';
import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { changeOver, peakOf } from '../model/lens-model';
import { REPLAY_TOGGLE_ATTRIBUTE, type WeekReplay } from '../model/use-week-replay';

/** The strip always reads as twelve weeks; weeks not counted yet hold their place. */
const WEEKS = 12;

/**
 * Twelve equal weekly cells on one scale, the twelve weeks' largest, along the bottom of the map:
 * the first week's count and date at the left, this week's at the right. Past weeks are quiet and
 * this week is crisp, so a fall reads from the right edge. A cell opens its week; arrow keys step,
 * Escape returns to this week; the replay walks them oldest first. `large` is the calm state's
 * strip: the lens's main element, headlined with the fall as a fact.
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
  size,
}: {
  weeks: readonly WorkaroundWeek[];
  scale: number;
  counting: boolean;
  replay: WeekReplay;
  fixedWaiting: number;
  mergedFewer: number;
  historyStart: string | null;
  /** The working tree's count, which this week's cell shows. */
  now: number;
  size: 'compact' | 'large';
}) {
  const t = useTranslations('topology.workarounds');
  const format = useFormatter();
  const cells = useRef<(HTMLButtonElement | null)[]>([]);
  const dateOf = (week: WorkaroundWeek) => format.dateTime(localDay(week.weekStart), { month: 'short', day: 'numeric' });
  const last = weeks.length - 1;
  const totalOf = (index: number) => (index === last && !counting ? now : weeks[index]!.total);
  const weekLabel = (index: number) => t('strip.week', { date: dateOf(weeks[index]!), count: totalOf(index) });
  const shown = replay.shown;
  const focusIndex = shown ?? last;
  // While it counts, the weeks still to come follow; counted, a short history stands under its last label.
  const spare = Math.max(0, WEEKS - weeks.length);
  const waiting = Array.from({ length: spare }, (_, index) => (
    <span key={`waiting-${index}`} aria-hidden data-testid="workarounds-week-spare" className="block h-px w-full bg-[color:var(--map-panel-divider)]" />
  ));
  const large = size === 'large';
  const peak = peakOf(weeks.slice(0, -1));

  const overall = counting || weeks.length < 2 ? null : changeOver(now, weeks[0]!.total);
  const headline =
    shown !== null
      ? weekLabel(shown)
      : large && !counting && peak && peak.total > now
        ? t('calmHeadline', { count: now, peak: peak.total, date: dateOf(peak) })
        : overall
          ? t('strip.title', { direction: overall.direction, weeks: weeks.length, before: weeks[0]!.total, after: now })
          : t('strip.label');

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === 'Escape' && shown !== null) {
      event.preventDefault();
      replay.show(null);
      cells.current[last]?.focus();
      return;
    }
    const delta = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (delta === 0) return;
    event.preventDefault();
    const next = Math.min(last, Math.max(0, index + delta));
    replay.show(next);
    cells.current[next]?.focus();
  };

  return (
    <section data-testid="workarounds-strip" data-size={size} data-replaying={replay.playing || undefined} className="flex flex-col gap-2">
      <div className="flex min-h-7 items-center gap-2">
        <h3
          aria-live="polite"
          data-testid="workarounds-strip-headline"
          className={cn(
            'min-w-0 flex-1 truncate',
            large ? 'text-title font-[var(--font-weight-strong)] text-[color:var(--map-panel-text-primary)]' : 'text-label text-[color:var(--map-panel-text-secondary)]',
          )}
        >
          {headline}
        </h3>
        {shown !== null && !replay.playing ? (
          <Chip size="sm" hoverInk="strong" hoverSurface="lift" className="shrink-0" onClick={() => replay.show(null)}>
            {t('strip.backToNow')}
          </Chip>
        ) : null}
        {!counting && weeks.length > 1 ? (
          <Tooltip content={t('strip.countedWith')} side="top">
            <Chip
              size="sm"
              hoverInk="strong"
              hoverSurface="lift"
              {...{ [REPLAY_TOGGLE_ATTRIBUTE]: '' }}
              data-testid="workarounds-replay"
              aria-pressed={replay.playing}
              onClick={replay.playing ? replay.stop : replay.start}
              className="shrink-0 gap-1.5"
            >
              {replay.playing ? <Square size={ICON_SIZE.sm} aria-hidden /> : <RotateCcw size={ICON_SIZE.sm} aria-hidden />}
              {replay.playing ? t('strip.stop') : t('strip.replay', { weeks: weeks.length })}
            </Chip>
          </Tooltip>
        ) : null}
      </div>
      <div role="group" aria-label={t('strip.label')} className={cn('grid grid-cols-12 items-end', large ? 'h-[120px] gap-1.5' : 'h-12 gap-1')}>
        {counting ? null : waiting}
        {weeks.map((week, index) => {
          const isNow = !counting && index === last;
          const selected = shown === index;
          const total = totalOf(index);
          const fixed = isNow && fixedWaiting > 0 ? Math.min(fixedWaiting, total) : 0;
          return (
            <button
              key={week.weekStart}
              ref={(node) => {
                cells.current[index] = node;
              }}
              type="button"
              data-testid="workarounds-week"
              data-week={week.weekStart}
              data-now={isNow || undefined}
              aria-pressed={selected}
              aria-label={weekLabel(index)}
              tabIndex={index === focusIndex ? 0 : -1}
              onClick={() => replay.show(selected ? null : index)}
              onKeyDown={(event) => onKeyDown(event, index)}
              className="group flex h-full min-w-0 flex-col items-stretch justify-end rounded-micro outline-offset-2"
            >
              <span
                className={cn(
                  'relative block min-h-px w-full',
                  selected
                    ? 'bg-[color:var(--map-panel-text-primary)]'
                    : isNow && shown === null
                      ? 'bg-[color:var(--map-panel-text-primary)]'
                      : isNow
                        ? 'bg-[color:var(--map-panel-text-tertiary)]'
                        : 'bg-[color:var(--color-overlay-3)] group-hover:bg-[color:var(--map-panel-text-quaternary)]',
                )}
                style={{ height: `${(total / scale) * 100}%` }}
              >
                {fixed > 0 ? (
                  <span
                    data-testid="workarounds-week-fixed"
                    className="absolute inset-x-0 top-0 block border border-dashed border-[color:var(--map-panel-text-primary)] bg-[color:var(--map-panel-surface)]"
                    style={{ height: `${(fixed / total) * 100}%` }}
                  />
                ) : null}
              </span>
            </button>
          );
        })}
        {counting ? waiting : null}
      </div>
      {weeks.length > 0 ? (
        <div aria-hidden className="flex items-baseline justify-between gap-3 text-caption tabular-nums">
          {/* Under the first bar; with too few weeks the two labels would meet, and the line below dates the start. */}
          {counting || weeks.length > WEEKS / 2 ? (
            <span className="text-[color:var(--map-panel-text-quaternary)]" style={counting ? undefined : { paddingLeft: `${(spare / WEEKS) * 100}%` }}>
              {t('strip.point', { date: dateOf(weeks[0]!), count: weeks[0]!.total })}
            </span>
          ) : null}
          {!counting ? (
            <span className="ml-auto text-right text-[color:var(--map-panel-text-primary)]">
              {fixedWaiting > 0 ? <span className="text-[color:var(--map-panel-text-secondary)]">{t('strip.fixed', { count: fixedWaiting })} · </span> : null}
              {mergedFewer > 0 ? <span className="text-[color:var(--map-panel-text-secondary)]">{t('result.merged', { count: mergedFewer })} · </span> : null}
              <span className="whitespace-nowrap">{t('strip.now', { count: now })}</span>
            </span>
          ) : null}
        </div>
      ) : null}
      {large && !counting ? <p className="text-label text-[color:var(--map-panel-text-secondary)]">{t('calmWatch')}</p> : null}
      {historyStart && !counting && weeks.length < WEEKS ? (
        <p className="text-caption leading-caption text-[color:var(--map-panel-text-quaternary)]">
          {t('strip.shortHistory', { date: format.dateTime(localDay(historyStart), { dateStyle: 'medium' }) })}
        </p>
      ) : null}
    </section>
  );
}

/** A `YYYY-MM-DD` day at local midnight, the way Rust named the week. */
function localDay(day: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year!, (month ?? 1) - 1, date ?? 1);
}

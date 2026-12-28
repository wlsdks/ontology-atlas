import { useCallback, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { BrandMark } from '@/shared/ui/marks/brand-mark';

import { dayAfterKey, WEEKDAYS, type DayGrid as Grid, type DayStep, type GridDay } from '../model/day-grid';

const STEP_GROUND: Record<DayStep, string> = {
  0: 'bg-[color:var(--color-growth-rest)]',
  1: 'bg-[color:var(--color-growth-day-1)]',
  2: 'bg-[color:var(--color-growth-day-2)]',
  3: 'bg-[color:var(--color-growth-day-3)]',
  4: 'bg-[color:var(--color-growth-day-4)]',
};

/**
 * Whole pixels, or a cell would be wider than its neighbour: 18 where all 53 weeks fit, less on a narrower
 * page, and 18 again beside the conversation, where the page is under 1200 and the year scrolls instead.
 */
const COLUMNS =
  '[--growth-day:min(18px,round(down,calc((100cqw_-_250px)/53),1px))] @max-[1119px]/days:[--growth-day:18px] grid grid-cols-[repeat(53,var(--growth-day))] justify-between @max-[1119px]/days:w-[1214px]';

/** The scroller's padding, which its fade covers: a day's words stay clear of it. */
const FADED_PX = 24;

const placeOf = (index: number) => ({ gridColumnStart: Math.floor(index / WEEKDAYS) + 1, gridRowStart: (index % WEEKDAYS) + 1 });

const EDGE_FADE = 'var(--tabbar-edge-fade)';
type CutEdges = { start: boolean; end: boolean };

const fadeOf = ({ start, end }: CutEdges) =>
  start || end ? `linear-gradient(to right, transparent 0, black ${start ? EDGE_FADE : '0px'}, black calc(100% - ${end ? EDGE_FADE : '0px'}), transparent 100%)` : undefined;

/** A year that no longer fits opens at today, and fades where more of it lies. */
function useYearScroller() {
  const scroller = useRef<HTMLDivElement | null>(null);
  const [cut, setCut] = useState<CutEdges>({ start: false, end: false });
  const measure = useCallback(() => {
    const box = scroller.current;
    if (!box) return;
    const start = box.scrollLeft > 1;
    const end = box.scrollLeft < box.scrollWidth - box.clientWidth - 1;
    setCut((was) => (was.start === start && was.end === end ? was : { start, end }));
  }, []);
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box) return;
    let didFit = true;
    const showToday = () => {
      const fits = box.scrollWidth <= box.clientWidth;
      if (didFit && !fits) box.scrollLeft = box.scrollWidth;
      didFit = fits;
      measure();
    };
    showToday();
    const observer = new ResizeObserver(showToday);
    observer.observe(box);
    return () => observer.disconnect();
  }, [measure]);
  return { scroller, measure, mask: fadeOf(cut) };
}

function useDayWords() {
  const t = useTranslations('myConstellation.cell');
  const format = useFormatter();
  return ({ date, commits, sessions, hasTwin }: GridDay) => {
    const counted = [commits > 0 ? t('commits', { count: commits, shown: format.number(commits) }) : null, sessions > 0 ? t('sessions', { count: sessions }) : null].filter((part) => part !== null);
    return { date: format.dateTime(new Date(`${date}T00:00:00Z`), { year: hasTwin ? 'numeric' : undefined, month: 'long', day: 'numeric', weekday: 'long', timeZone: 'UTC' }), counted: counted.length > 0 ? counted.join(' · ') : t('nothing') };
  };
}

/** A year by days, a column a week from Monday down, with Moru on today. `isStill`: the shape alone, while the year is read. */
export function DayGrid({ grid, isStill = false }: { grid: Grid; isStill?: boolean }) {
  const t = useTranslations('myConstellation');
  const format = useFormatter();
  const wordsOf = useDayWords();
  const today = grid.days.length - 1;
  // Dates, not places: a year read on a new week begins later, and every day moves a column.
  const [stop, setStop] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const { scroller, measure, mask } = useYearScroller();
  const cells = useRef<HTMLDivElement | null>(null);
  const placeOnGrid = (date: string | null) => (date === null ? -1 : grid.days.findIndex((day) => day.date === date));
  const stopAt = placeOnGrid(stop);
  const tabStop = stopAt < 0 ? today : stopAt;
  const shownAt = isStill ? -1 : placeOnGrid(shown);
  const shownDay = grid.days[shownAt];

  const dateAt = (target: EventTarget) => (target as HTMLElement).dataset.date ?? null;
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') return setShown(null);
    const next = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ? null : dayAfterKey(event.key, tabStop, grid.days.length);
    if (next === null) return;
    event.preventDefault();
    cells.current?.querySelector<HTMLElement>(`[data-day="${next}"]`)?.focus();
  };
  const onFocus = (event: FocusEvent) => {
    const date = dateAt(event.target);
    if (date === null) return;
    setStop(date);
    setShown(date);
  };

  const rows = useMemo(
    () =>
      Array.from({ length: WEEKDAYS }, (_, weekday) =>
        grid.days.flatMap((day, index) => {
          if (index % WEEKDAYS !== weekday) return [];
          const words = wordsOf(day);
          return [{ index, day, label: `${words.date}, ${words.counted}` }];
        }),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the words change with the page's language alone, which loads it anew
    [grid],
  );

  return (
    <div className="@container/days">
      {/* Room for Moru's back and head, which the scroller would cut. */}
      <div ref={scroller} data-testid="day-grid-scroller" onScroll={measure} style={{ maskImage: mask }} className="-mx-6 -mt-9 overflow-x-auto px-6 pt-9 pb-1">
        <div aria-hidden className={cn(COLUMNS, 'mb-2.5 text-body leading-body text-[color:var(--color-text-quaternary)]')}>
          {grid.months.map(({ week, date }) => (
            <span key={date} style={{ gridColumnStart: week + 1, gridRowStart: 1 }} className="w-0 whitespace-nowrap">
              {format.dateTime(new Date(`${date}T00:00:00Z`), { month: 'short', timeZone: 'UTC' })}
            </span>
          ))}
        </div>
        <div className="relative">
          <div
            ref={cells}
            role={isStill ? undefined : 'grid'}
            aria-hidden={isStill || undefined}
            aria-label={isStill ? undefined : t('gridLabel')}
            aria-readonly={isStill ? undefined : true}
            data-testid="day-grid"
            className={cn(COLUMNS, 'grid-rows-[repeat(7,var(--growth-day))] gap-y-[5px]')}
            onKeyDown={onKeyDown}
            onFocus={onFocus}
            onBlur={() => setShown(null)}
            onPointerOver={(event: PointerEvent) => setShown(dateAt(event.target))}
            onPointerLeave={() => setShown(null)}
          >
            {rows.map((row, weekday) => (
              <div key={weekday} role={isStill ? undefined : 'row'} className="contents">
                {row.map(({ index, day, label }) =>
                  isStill ? (
                    <span key={day.date} style={placeOf(index)} className={cn('rounded-micro', STEP_GROUND[0])} />
                  ) : (
                    <div
                      key={day.date}
                      role="gridcell"
                      aria-label={label}
                      data-day={index}
                      data-date={day.date}
                      data-step={day.step}
                      tabIndex={index === tabStop ? 0 : -1}
                      style={placeOf(index)}
                      className={cn(
                        'rounded-micro outline-offset-1 hover:outline-1 hover:outline-[color:var(--color-border-strong)] focus-visible:outline-2 focus-visible:outline-[color:var(--color-indigo-accent)]',
                        STEP_GROUND[day.step],
                      )}
                    />
                  ),
                )}
              </div>
            ))}
            {isStill ? null : (
              <div aria-hidden style={placeOf(today)} className="pointer-events-none relative">
                <BrandMark detail="full" alt="" className="absolute -top-[52px] -left-[23px] max-w-none" />
              </div>
            )}
            {shownDay ? <DayWords key={shownDay.date} index={shownAt} words={wordsOf(shownDay)} scroller={scroller} /> : null}
          </div>
        </div>
      </div>
    </div>
  );
}

type WordsSide = 'start' | 'middle' | 'end';
const SIDES: Record<WordsSide, string> = { start: 'left-0', middle: 'left-1/2 -translate-x-1/2', end: 'right-0' };

/** The words of the pointed or focused day, over it and whole in the part of the year on view. A reader hears them as the cell's own name. */
function DayWords({ index, words, scroller }: { index: number; words: { date: string; counted: string }; scroller: RefObject<HTMLDivElement | null> }) {
  const box = useRef<HTMLDivElement | null>(null);
  const [side, setSide] = useState<WordsSide>('middle');
  useLayoutEffect(() => {
    const view = scroller.current;
    const chip = box.current;
    if (!view || !chip) return;
    const place = () => {
      const edges = view.getBoundingClientRect();
      const day = chip.parentElement!.getBoundingClientRect();
      const middle = (day.left + day.right) / 2;
      const half = chip.offsetWidth / 2;
      setSide(middle - half < edges.left + FADED_PX ? 'start' : middle + half > edges.right - FADED_PX ? 'end' : 'middle');
    };
    place();
    // A key that moves to a day out of view scrolls to it after its words are drawn.
    view.addEventListener('scroll', place);
    return () => view.removeEventListener('scroll', place);
  }, [scroller]);
  return (
    <div aria-hidden style={placeOf(index)} className="pointer-events-none relative z-10">
      <div
        ref={box}
        data-testid="day-words"
        className={cn('absolute bottom-full mb-1.5 flex gap-2 whitespace-nowrap rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] px-2 py-1 text-label text-[color:var(--color-text-primary)] shadow-[var(--shadow-elevation-1)]', SIDES[side])}
      >
        <span className="text-[color:var(--color-text-tertiary)]">{words.date}</span>
        <span className="tabular-nums">{words.counted}</span>
      </div>
    </div>
  );
}

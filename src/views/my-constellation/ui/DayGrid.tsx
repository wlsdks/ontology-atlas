import { useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { MoruOnLedge } from '@/features/moru';
import type { NamedAgent } from '@/shared/contract/agent-harness';
import { cn } from '@/shared/lib/cn';

import { dayAfterKey, WEEKDAYS, type DayGrid as Grid, type DayStep } from '../model/day-grid';
import { roomForWords, sideFor, standingX, wordsLeft, type View, type WordsSide } from '../model/ledge';
import { usePointedDay } from '../model/use-pointed-day';
import { DayWords, useWordsOfDay } from './DayWords';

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

/** The scroller's padding, so that Moru and a ring beside the first or the last week are not cut. */
const SCROLLER_PADDING = 24;

const placeOf = (index: number) => ({ gridColumnStart: Math.floor(index / WEEKDAYS) + 1, gridRowStart: (index % WEEKDAYS) + 1 });

const EDGE_FADE = 'var(--tabbar-edge-fade)';
type CutEdges = { start: boolean; end: boolean };

const fadeOf = ({ start, end }: CutEdges) =>
  start || end ? `linear-gradient(to right, transparent 0, black ${start ? EDGE_FADE : '0px'}, black calc(100% - ${end ? EDGE_FADE : '0px'}), transparent 100%)` : undefined;

/** A year that no longer fits opens at today, stays there as its room changes, and fades where more of it lies. */
function useYearScroller() {
  const scroller = useRef<HTMLDivElement | null>(null);
  const isAtToday = useRef(true);
  const [cut, setCut] = useState<CutEdges>({ start: false, end: false });
  const measure = useCallback(() => {
    const box = scroller.current;
    if (!box) return;
    const start = box.scrollLeft > 1;
    const end = box.scrollLeft < box.scrollWidth - box.clientWidth - 1;
    isAtToday.current = !end;
    setCut((was) => (was.start === start && was.end === end ? was : { start, end }));
  }, []);
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const showToday = () => {
      if (isAtToday.current) box.scrollLeft = box.scrollWidth;
      measure();
    };
    showToday();
    const observer = new ResizeObserver(showToday);
    observer.observe(box);
    return () => observer.disconnect();
  }, [measure]);
  return { scroller, measure, mask: fadeOf(cut) };
}

const middleOf = (cell: HTMLElement) => cell.offsetLeft + cell.offsetWidth / 2;

/**
 * A year by days, a column a week from Monday down, and Moru on the ledge over it: at today, or at the
 * week of the day a person points at, with that day's words beside him. `isRead` false: no day
 * can be pointed at yet, he reads, and a day not known to have a record stands back until `areDaysKnown`.
 * `isArriving`: the days light up from him back as they come in (`app/styles/motion-year.css`).
 */
export function DayGrid({ grid, isRead = true, areDaysKnown = isRead, chosen = null, isArriving = false }: { grid: Grid; isRead?: boolean; areDaysKnown?: boolean; chosen?: NamedAgent | null; isArriving?: boolean }) {
  const t = useTranslations('myConstellation');
  const format = useFormatter();
  const wordsOf = useWordsOfDay();
  const today = grid.days.length - 1;
  // Dates, not places: a year read on a new week begins later, and every day moves a column.
  const [stop, setStop] = useState<string | null>(null);
  const { shown, visited, show, point, leave } = usePointedDay();
  const { scroller, measure, mask } = useYearScroller();
  const cells = useRef<HTMLDivElement | null>(null);
  const wordsBox = useRef<HTMLDivElement | null>(null);
  const placeOnGrid = (date: string | null) => (date === null ? -1 : grid.days.findIndex((day) => day.date === date));
  const stopAt = placeOnGrid(stop);
  const tabStop = stopAt < 0 ? today : stopAt;
  const shownDay = grid.days[isRead ? placeOnGrid(shown) : -1];
  const visitedAt = placeOnGrid(visited);
  const visitedWeek = visitedAt < 0 ? null : Math.floor(visitedAt / WEEKDAYS);

  const viewNow = (): View => {
    const left = (scroller.current?.scrollLeft ?? 0) - SCROLLER_PADDING;
    return { left, right: left + (scroller.current?.clientWidth ?? 0) };
  };
  const yearWidth = () => cells.current?.offsetWidth ?? 0;
  const homeX = () => standingX(yearWidth(), yearWidth(), { left: 0, right: Infinity });
  const goalX = () => {
    const cell = visitedWeek === null ? null : cells.current?.querySelector<HTMLElement>(`[data-day="${visitedWeek * WEEKDAYS}"]`);
    return cell ? standingX(middleOf(cell), yearWidth(), viewNow()) : homeX();
  };

  const stood = useRef<{ x: number; side: WordsSide }>({ x: Infinity, side: 'left' });
  useLayoutEffect(() => {
    const placeWords = () => {
      const x = goalX();
      stood.current = { x, side: sideFor(stood.current.x, x, stood.current.side) };
      const box = wordsBox.current;
      if (!box) return;
      box.toggleAttribute('data-tight', false);
      box.style.maxWidth = '';
      const { side, room, isTight } = roomForWords(x, box.offsetWidth, stood.current.side, viewNow());
      box.toggleAttribute('data-tight', isTight);
      box.style.maxWidth = isTight ? `${room}px` : '';
      box.style.transform = `translateX(${Math.round(wordsLeft(x, box.offsetWidth, side))}px)`;
    };
    placeWords();
    // A key that moves to a day out of view scrolls to it after its words are drawn.
    const view = scroller.current;
    view?.addEventListener('scroll', placeWords, { passive: true });
    return () => view?.removeEventListener('scroll', placeWords);
  });

  const dateAt = (target: EventTarget) => (target as HTMLElement).dataset.date ?? null;
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') return leave();
    const next = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ? null : dayAfterKey(event.key, tabStop, grid.days.length);
    if (next === null) return;
    event.preventDefault();
    cells.current?.querySelector<HTMLElement>(`[data-day="${next}"]`)?.focus();
  };
  const onFocus = (event: FocusEvent) => {
    const date = dateAt(event.target);
    if (date === null) return;
    setStop(date);
    show(date);
    // The words stand over the whole year, which a page scrolled down has under its title bar.
    if (event.target.matches(':focus-visible')) event.target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };

  const rows = useMemo(
    () =>
      Array.from({ length: WEEKDAYS }, (_, weekday) =>
        grid.days.flatMap((day, index) => (index % WEEKDAYS === weekday ? [{ index, day, label: isRead ? wordsOf(day).said : undefined }] : [])),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the words change with the page's language alone, which loads it anew
    [grid, isRead],
  );

  return (
    <div className="@container/days">
      {/* The ledge is 62 high; the 10 over it are the gap to the title, where words of three lines reach. */}
      <div ref={scroller} data-testid="day-grid-scroller" onScroll={measure} style={{ maskImage: mask }} className="-mx-6 -mt-2.5 overflow-x-auto px-6 pt-18 pb-1">
        <div className="relative w-max min-w-full">
          <div
            ref={cells}
            role={isRead ? 'grid' : undefined}
            aria-hidden={!isRead || undefined}
            aria-label={isRead ? t('gridLabel') : undefined}
            aria-readonly={isRead || undefined}
            data-testid="day-grid"
            data-arriving={isArriving || undefined}
            className={cn(COLUMNS, 'grid-rows-[repeat(7,var(--growth-day))] gap-y-[5px]')}
            onKeyDown={onKeyDown}
            onFocus={onFocus}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) leave();
            }}
            onPointerOver={(event) => {
              const date = dateAt(event.target);
              if (date !== null) point(date);
            }}
            onPointerLeave={leave}
          >
            {rows.map((row, weekday) => (
              <div key={weekday} role={isRead ? 'row' : undefined} className="contents">
                {row.map(({ index, day, label }) => (
                  <div
                    key={day.date}
                    role={isRead ? 'gridcell' : undefined}
                    aria-label={label}
                    data-day={index}
                    data-date={isRead ? day.date : undefined}
                    data-step={day.step}
                    data-shown={day === shownDay || undefined}
                    tabIndex={isRead ? (index === tabStop ? 0 : -1) : undefined}
                    style={{ ...placeOf(index), '--weekday': weekday, ...(isArriving && { '--year-back': 1 - index / today }) } as CSSProperties}
                    className={cn(
                      // The ledge and the gap over it, and the days above this one.
                      'scroll-mt-[calc(var(--app-title-bar-height)+4.5rem+var(--weekday)*(var(--growth-day)+5px))] rounded-micro outline-[1.5px] outline-offset-2 outline-transparent data-shown:outline-[color:var(--color-text-primary)] focus-visible:outline-2 focus-visible:outline-[color:var(--color-indigo-accent)]',
                      STEP_GROUND[day.step],
                      isArriving ? 'motion-year-day' : 'transition-[outline-color,opacity] duration-[var(--motion-fast)]',
                      !areDaysKnown && day.step === 0 && 'opacity-42',
                      chosen !== null && day.step > 0 && !day.agents.some(({ agent }) => agent === chosen) && 'opacity-28',
                    )}
                  />
                ))}
              </div>
            ))}
          </div>
          {shownDay ? <DayWords ref={wordsBox} words={wordsOf(shownDay)} /> : null}
          <MoruOnLedge
            act={isRead ? 'walks' : 'reads'}
            goal={visitedWeek === null ? 'home' : `week ${visitedWeek}`}
            goalX={goalX}
            scroller={scroller}
          />
        </div>
        <div aria-hidden className={cn(COLUMNS, 'mt-2 text-body leading-body text-[color:var(--color-text-quaternary)]')}>
          {grid.months.map(({ week, date }) => (
            <span key={date} style={{ gridColumnStart: week + 1, gridRowStart: 1 }} className="w-0 whitespace-nowrap">
              {format.dateTime(new Date(`${date}T00:00:00Z`), { month: 'short', timeZone: 'UTC' })}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

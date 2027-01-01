import { useEffect, useRef, type PointerEvent, type RefObject } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { TicketsOfDay } from '@/shared/contract/tickets';

import type { PictureLayout } from '../../../model/relations/picture/layout';
import { ABOVE_NOW_PX, STRIP_PX } from '../../../model/relations/picture/measures';

const DAYS = 90;
const UNDER_DAYS_PX = 4;
const BARS_FROM_PX = 32;
const DOT_X_PX = 25.5;
const MONTHS_APART_PX = 14;
const UNDER_NOW_PX = 8;
/** From the top of a month's letters to the line they stand on, and to their foot. */
const MONTH_BASE_PX = 9;
const MONTH_FOOT_PX = 12;
const DAY_MS = 86_400_000;

/** Where each of the last 90 days begins on this computer's clock, the newest first. */
export function dayStartsBefore(atMs: number): string[] {
  return Array.from({ length: DAYS }, (_, back) => {
    const day = new Date(atMs);
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() - back);
    return day.toISOString();
  });
}

/** Each month at its newest day, under the line of now and a little lower where the one above needs the room; one that would be cut is left out. */
export function monthLabels(days: readonly Pick<TicketsOfDay, 'startsAt'>[], dayPx: number, heightPx: number): { startsAt: string; top: number }[] {
  const labels: { startsAt: string; top: number }[] = [];
  days.forEach(({ startsAt }, at) => {
    if (at > 0 && new Date(startsAt).getMonth() === new Date(days[at - 1]!.startsAt).getMonth()) return;
    const top = Math.max(ABOVE_NOW_PX + UNDER_NOW_PX, ABOVE_NOW_PX + at * dayPx, (labels.at(-1)?.top ?? -Infinity) + MONTHS_APART_PX);
    if (top + MONTH_FOOT_PX <= heightPx) labels.push({ startsAt, top });
  });
  return labels;
}

interface DayStripProps {
  days: readonly TicketsOfDay[];
  layout: PictureLayout;
  scroller: RefObject<HTMLDivElement | null>;
  scale: number;
  heightPx: number;
  /** When those that the panel speaks of began. */
  litMs: readonly number[];
  onDay: (startsAt: string) => void;
}

/** The last 90 days, a bar for the tickets of each, and a frame around those in view. For the pointer alone: the keys walk the tickets themselves. */
export function DayStrip({ days, layout, scroller, scale, heightPx, litMs, onDay }: DayStripProps) {
  const t = useTranslations('tickets.relations.picture');
  const format = useFormatter();
  const frame = useRef<SVGRectElement>(null);
  const dayPx = (heightPx - ABOVE_NOW_PX - UNDER_DAYS_PX) / DAYS;
  const most = Math.max(1, ...days.map(({ tickets }) => tickets));
  const newestMs = days[0] ? Date.parse(days[0].startsAt) + DAY_MS : 0;
  const yAt = (atMs: number) => ABOVE_NOW_PX + Math.min(DAYS, Math.max(0, (newestMs - atMs) / DAY_MS)) * dayPx;

  useEffect(() => {
    const element = scroller.current;
    if (!element) return undefined;
    const look = () => {
      const from = yAt(layout.clock.momentAt(element.scrollTop / scale - layout.nowPx));
      const to = yAt(layout.clock.momentAt((element.scrollTop + element.clientHeight) / scale - layout.nowPx));
      frame.current?.setAttribute('y', String(from - 2));
      frame.current?.setAttribute('height', String(Math.max(dayPx, to - from) + 4));
    };
    look();
    element.addEventListener('scroll', look, { passive: true });
    return () => element.removeEventListener('scroll', look);
  });

  const choose = (event: PointerEvent<SVGSVGElement>) => {
    if (event.type === 'pointermove' && event.buttons !== 1) return;
    if (event.type === 'pointerdown') event.currentTarget.setPointerCapture(event.pointerId);
    const at = Math.floor((event.clientY - event.currentTarget.getBoundingClientRect().top - ABOVE_NOW_PX) / dayPx);
    const day = days[Math.min(days.length - 1, Math.max(0, at))];
    if (day) onDay(day.startsAt);
  };
  const months = monthLabels(days, dayPx, heightPx);
  return (
    <svg aria-hidden data-testid="tickets-day-strip" width={STRIP_PX} height={heightPx} onPointerDown={choose} onPointerMove={choose} className="absolute right-3 top-0 touch-none select-none text-label tabular-nums">
      <text x={STRIP_PX - 1} y={ABOVE_NOW_PX - 12} textAnchor="end" className="fill-[var(--color-text-tertiary)]">{t('days')}</text>
      {days.map(({ startsAt, tickets }, at) => <rect key={startsAt} data-day={startsAt} x={BARS_FROM_PX} y={ABOVE_NOW_PX + at * dayPx} width={(tickets / most) * (STRIP_PX - BARS_FROM_PX)} height={Math.max(1, dayPx - 1.5)} className="fill-[var(--ticket-paper-pressed)]" />)}
      {months.map(({ top, startsAt }) => <text key={startsAt} data-month x={0} y={top + MONTH_BASE_PX} className="fill-[var(--color-text-tertiary)]">{format.dateTime(Date.parse(startsAt), { month: 'short' })}</text>)}
      {litMs.map((atMs) => <circle key={atMs} cx={DOT_X_PX} cy={yAt(atMs)} r={2.5} className="fill-[var(--color-indigo-accent)]" />)}
      <rect ref={frame} x={BARS_FROM_PX - 3} width={STRIP_PX - BARS_FROM_PX + 2} rx={3} className="fill-none stroke-[var(--color-text-primary)] [stroke-width:1.5]" />
    </svg>
  );
}

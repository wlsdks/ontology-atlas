import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import type { Unit } from '../../model/chart-choice';
import { clock, clockMinute } from '../../model/clock';
import { highPlace, textWidth } from '../../model/lane-words';
import { momentAt, movedTo, type Moment, type MomentMove } from '../../model/record';
import { usesAt, type Story } from '../../model/story';
import { QUIET } from '../frame/Box';
import { Drawing } from './Drawing';
import { useMomentWords } from './MomentCard';
import { CHART_HEIGHT, chartTop, paintChart } from './paint-chart';
import { useSlide } from './use-slide';

const MINUTE_MS = 60_000;
const BODY_PX = 13;
/** This near the left edge the word of the high stands right of its line. */
/** The first time begins at the edge and the second stands about its moment: closer than this they touch. */
const APART_FROM_THE_FIRST = 62;
const GAP_WORDS_FROM = 120;

const MOVES: Partial<Record<string, [plain: MomentMove, shifted: MomentMove]>> = {
  ArrowLeft: ['back', 'minuteBack'],
  ArrowRight: ['on', 'minuteOn'],
  Home: ['first', 'first'],
  End: ['last', 'last'],
};

export interface Crosshair {
  /** The moment it stands at; the pointer goes before what a key or a press holds. */
  shown: Moment | null;
  heldMs: number | null;
  onPoint: (atMs: number | null) => void;
  onHold: (atMs: number | null) => void;
}

interface TimeChartProps {
  story: Story;
  unit: Unit;
  minutes: 5 | 15;
  width: number;
  /** The last reading could not be had again: what was read steps back, and the times and names stay as legible as ever. */
  isStale: boolean;
  /** The session that is open; its part stays and the others step back. */
  chosen: string | null;
  crosshair: Crosshair;
  recordedFromMs: number | null;
  /** The session list, which tells the tool uses, is read. */
  usesRead: boolean;
}

/** What the cores or the memory were taken by, on the time axis that the lanes under it share. */
export function TimeChart({ story, unit, minutes, width, isStale, chosen, crosshair, recordedFromMs, usesRead }: TimeChartProps) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer.glance');
  const wordsOf = useMomentWords();
  const slider = useRef<HTMLDivElement>(null);
  const { window, moments, record, sessions, high } = story;
  const { shown, heldMs, onHold, onPoint } = crosshair;
  const slide = useSlide<HTMLDivElement>(window, width);
  const x = (atMs: number) => (width * (atMs - window.fromMs)) / (window.toMs - window.fromMs);

  const top = chartTop(moments.reduce((most, { value }) => Math.max(most, value), 0), unit);
  const hues = sessions.map(({ hue }) => hue).join(' ');
  const at = sessions.findIndex(({ key }) => key === chosen);
  const paint = useMemo(
    () => paintChart({ record, window, width, unit, top, hues: sessions.map(({ hue }) => hue), chosen: at === -1 ? null : at }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- of the sessions only their hues are drawn
    [record, window, width, unit, top, hues, at],
  );

  // Opened at a moment from elsewhere, the chart takes the keyboard there.
  useEffect(() => {
    if (heldMs !== null) slider.current?.focus({ preventScroll: true });
  }, [heldMs]);

  const onKeyDown = (event: KeyboardEvent) => {
    const move = MOVES[event.key]?.[event.shiftKey ? 1 : 0];
    const isRelease = event.key === 'Escape' && shown !== null;
    if (move === undefined && event.key !== 'Enter' && !isRelease) return;
    event.preventDefault();
    event.stopPropagation();
    onPoint(null);
    onHold(isRelease ? null : move === undefined ? (shown ?? moments.at(-1))?.atMs ?? null : movedTo(moments, shown?.atMs ?? null, move));
  };

  const name = own('chartName', { unit: t(`timeline.${unit}`), minutes });
  const reading = shown ?? moments.at(-1);
  const spoken = reading && wordsOf({ moment: reading, unit, sessions, toolUses: usesRead ? usesAt(sessions, reading.atMs) : null });
  const summary = high ? t('timeline.summary', { now: moments.at(-1)!.value.toFixed(1), high: high.moment.value.toFixed(1), time: clockMinute(high.moment.atMs) }) : name;
  const highOf = { value: high?.moment.value.toFixed(1) ?? '', unit };
  // Its figure is set in a heavier face, which is a little wider.
  const place = high && highPlace(x(high.moment.atMs), width, textWidth(name, BODY_PX), textWidth(own.markup('highest', { ...highOf, figure: (words) => words }), BODY_PX) + 3);
  const parts = minutes === 5 ? 5 : 3;
  const labels = Array.from({ length: parts + 1 }, (_, index) => window.fromMs + (index * minutes * MINUTE_MS) / parts);
  return (
    <div data-testid="timeline-chart" className="absolute top-3.5" style={{ width }}>
      <div className="relative overflow-hidden rounded-chip bg-[color:var(--color-canvas)]" style={{ height: CHART_HEIGHT }}>
        <div ref={slide} className={cn('absolute inset-0', isStale && 'opacity-(--opacity-stale)')}><Drawing testId="timeline-canvas" width={width} height={CHART_HEIGHT} paint={paint} className="left-0 top-0" /></div>
        {labels.slice(1, -1).map((atMs, index) => <i key={index} aria-hidden className="absolute inset-y-0 w-px bg-[color:var(--color-divider)]" style={{ left: x(atMs) }} />)}
        {moments.length === 0 ? <p className={cn('absolute inset-0 grid place-items-center px-3 text-center', QUIET)}>{t('timeline.first')}</p> : null}
        {record.unread.map(({ fromMs, toMs, why }) => {
          const room = x(toMs) - x(fromMs);
          const words = why === 'closed' ? t('computer.gap') : why === 'before' && recordedFromMs !== null && moments.length > 0 ? t('timeline.recordedFrom', { time: clockMinute(recordedFromMs) }) : null;
          if (words === null || room < GAP_WORDS_FROM) return null;
          return <p key={fromMs} className={cn('absolute bottom-2 px-2.5', why === 'before' ? 'text-right' : 'text-center', QUIET)} style={{ left: x(fromMs), width: room }}>{words}</p>;
        })}
      </div>
      {place?.hidesName && shown === null ? null : <p aria-hidden data-testid="timeline-name" className={cn('pointer-events-none absolute left-3 top-1.5 whitespace-nowrap', QUIET)}>{name}</p>}
      <div
        ref={slider} role="slider" tabIndex={0} aria-label={summary} aria-orientation="horizontal" aria-valuemin={window.fromMs} aria-valuemax={window.toMs} aria-valuenow={reading?.atMs ?? window.toMs}
        aria-valuetext={spoken && reading ? [clock(reading.atMs), spoken.head, ...spoken.lines.map((line) => `${line.name} ${line.value}`)].join(' · ') : undefined}
        data-testid="timeline-crosshair"
        className="absolute inset-x-0 top-0 rounded-chip outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
        style={{ height: CHART_HEIGHT }}
        onPointerMove={(event) => onPoint(momentAt(moments, window.fromMs + (event.nativeEvent.offsetX / width) * (window.toMs - window.fromMs))?.atMs ?? null)}
        onPointerLeave={() => onPoint(null)}
        onClick={() => onHold(shown === null || heldMs === shown.atMs ? null : shown.atMs)}
        onBlur={() => onHold(null)}
        onKeyDown={onKeyDown}
      />
      {high === null || place === null || shown !== null ? null : (
        <button type="button" data-testid="timeline-high" onClick={() => onHold(high.moment.atMs)}
          className={cn('absolute top-1.5 whitespace-nowrap rounded-micro text-body leading-body text-[color:var(--color-text-primary)] outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]', isStale && 'opacity-(--opacity-stale)')}
          style={{ left: place.left }}>
          {own.rich('highest', { ...highOf, figure: (words) => <b className="font-[var(--font-weight-emphasis)]">{words}</b> })}
        </button>
      )}
      {labels.map((atMs, index) => (index === 1 && width / parts < APART_FROM_THE_FIRST ? null : (
        <span key={index} aria-hidden data-testid="timeline-time" className={cn('absolute', QUIET, index === 0 ? '' : index === parts ? '-translate-x-full' : '-translate-x-1/2')} style={{ left: x(atMs), top: CHART_HEIGHT + 6 }}>
          {index === parts ? own('now') : clockMinute(atMs)}
        </span>
      )))}
    </div>
  );
}

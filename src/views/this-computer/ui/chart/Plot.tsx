import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { StepLine } from '@/shared/ui/step-line/step-line';
import { type MonitorSession, sessionColour, SessionTile } from '@/widgets/work-monitor';
import { Drawing, type Box } from './Drawing';
import { MomentCard, useMomentWords } from './MomentCard';
import { paintPlot } from './paint-plot';
import { PeakPlates, PLATE_ROOM } from './PeakPlates';
import { frameOf, LANE, placeBands, placePlates, placeTiles, textWidth, timeLabelsOf, timeOf, xOf, yOf, type TimelineSize } from './timeline-layout';
import { holdersOf, momentAt, movedTo, peaksOf, scaleOf, type LoadRecord, type Moment, type MomentMove, type ShownWindow } from './timeline-series';
import type { Unit } from '../../model/chart-choice';
import { bandsOf, commandOfHolders, SAMPLE_REACH_MS, usesAt, usesOf, type CommitMark } from './timeline-work';
import type { SessionStep } from '../../model/steps';
import { BAND_ROOM, BODY_PX, figure, LABEL_PX, useStepWidth } from './timeline-words';
import { clock, clockMinute } from '../../model/clock';

const WORDS_CLASS = 'pointer-events-none absolute whitespace-nowrap text-label text-[color:var(--color-text-tertiary)]';
const TICK_OFF_NOW = 17;
/** Of fewer moments none is a peak yet. */
const MOMENTS_FOR_PEAKS = 6;
const TIME_OFF_CROSSHAIR = 66;
const UNREAD_WORDS_FROM = 92;
/** A record this short says that it goes on by itself. */
const GROWS_SOON_MS = 60_000;
/** A flag's words need this much before the next flag, and stand right of the pane's own heading. */
const FLAG_WORDS = 64;
const HEADING_WIDTH = { plain: 150, knownFrom: 300 };

const MOVES: Record<string, [plain: MomentMove, shifted: MomentMove]> = {
  ArrowLeft: ['back', 'minuteBack'],
  ArrowRight: ['on', 'minuteOn'],
  Home: ['first', 'first'],
  End: ['last', 'last'],
};

export interface Crosshair {
  /** Where the pointer is, and what a key or a press holds. The pointer goes first. */
  pointedMs: number | null;
  heldMs: number | null;
  onPoint: (atMs: number | null) => void;
  onHold: (atMs: number | null) => void;
}

export interface PlotProps {
  box: Box;
  size: TimelineSize;
  window: ShownWindow;
  /** `null` with the load switched off. */
  load: { record: LoadRecord; moments: readonly Moment[]; unit: Unit; capacity: number | null; live: boolean; recordedFromMs: number | null } | null;
  /** Whose areas and bins are drawn, by number: every session, or the one charted. */
  sessions: readonly MonitorSession[];
  single: boolean;
  steps: readonly SessionStep[];
  /** The session list, which tells the tool uses, is read. */
  usesRead: boolean;
  /** With every step newer than this known; `null`: all of them. */
  stepsKnownFromMs: number | null;
  failures: readonly number[];
  commits: readonly CommitMark[];
  crosshair: Crosshair;
  onSession: (session: MonitorSession, atMs: number) => void;
  codeAdvance: number;
}

/** The line with its areas, the commands under it and the tool uses under those, on one time axis. */
export function Plot({ box, size, window, load, sessions, single, steps, usesRead, stepsKnownFromMs, failures, commits, crosshair, onSession, codeAdvance }: PlotProps) {
  const t = useTranslations('workStatus');
  const stepWidth = useStepWidth(codeAdvance);
  const wordsOf = useMomentWords();
  const slider = useRef<HTMLDivElement>(null);
  const hue = sessions[0]?.hue ?? null;
  const colour = single ? sessionColour(hue) : 'var(--color-text-primary)';

  const bands = bandsOf(steps, window);
  const wide = (lanes: number) => frameOf(box.width, box.height, lanes, load === null ? 'off' : single ? 'session' : 'computer');
  const bandWidths = bands.map(band => ({ band, wordsWidth: stepWidth(band.step, BAND_ROOM[size]) }));
  const lanes = Math.max(0, ...placeBands(bandWidths, wide(1), window).map(({ lane }) => lane + 1));
  const frame = wide(lanes);
  const placed = placeBands(bandWidths, frame, window);
  const uses = usesOf(sessions, window);
  const x = xOf(frame, window);

  const high = load?.moments.reduce((most, { value }) => Math.max(most, value), 0) ?? 0;
  const scale = load && load.capacity !== null ? scaleOf(high, load.capacity, load.unit, single) : null;
  const y = yOf(frame, scale?.top ?? 1);
  const nowValue = load?.live ? (load.moments.at(-1)?.value ?? null) : null;
  const waitSinceMs = single ? (sessions[0]?.agent.ask?.sinceMs ?? null) : null;

  const drawing = { frame, window, load: load && scale ? { record: load.record, scale, nowValue, dim: !load.live } : null, hues: sessions.map(session => session.hue), single, waitSinceMs, bands: placed, bins: uses.bins, usesTop: uses.top };
  // What is drawn, by value: a pointer that moves the crosshair repaints nothing.
  const drawnKey = JSON.stringify([frame, window, sessions.map(({ key }) => key), load?.unit, load?.moments.at(-1), load?.live, load?.record.runs.length, load?.record.unread, drawing.hues, waitSinceMs, placed.map(({ lane, from, to, band }) => [lane, from, to, band.session.key]), uses]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `drawnKey` holds every value it reads
  const paint = useMemo(() => paintPlot(drawing), [drawnKey]);

  const plates = useMemo(() => {
    if (!load || load.unit === 'memory' || load.moments.length < MOMENTS_FOR_PEAKS) return [];
    const found = peaksOf(load.moments, window, single).map(peak => {
      const holders = single ? [] : holdersOf(peak.moment, sessions);
      const during = { fromMs: peak.moment.atMs - SAMPLE_REACH_MS, toMs: peak.moment.atMs };
      const command = commandOfHolders(single ? sessions.map(session => ({ session })) : holders, steps, during);
      const words = textWidth(peak.high ? t('timeline.peak', { value: figure(peak.moment.value) }) : figure(peak.moment.value), BODY_PX);
      const bare = 18 + words + holders.reduce((sum, { value }) => sum + 24 + (holders.length > 1 ? 6 + textWidth(figure(value), LABEL_PX) : 0), 0);
      return { peak, holders, command, bare, whole: command ? bare + (single ? 8 : 6) + stepWidth(command.step, PLATE_ROOM) : bare };
    });
    const by = new Map(found.map(each => [each.peak, each]));
    return placePlates(found, load.moments, frame, x, y).map(plate => ({ ...plate, holders: by.get(plate.peak)!.holders, command: by.get(plate.peak)!.command }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the frame and both scales follow from what is named here
  }, [drawnKey, steps, sessions, codeAdvance, t]);

  const shown = momentAt(load?.moments ?? [], crosshair.pointedMs) ?? momentAt(load?.moments ?? [], crosshair.heldMs);
  const crossX = shown ? x(shown.atMs) : null;
  const tiles = load && !single ? placeTiles(load.record.runs, sessions.length, x, y, crossX) : [];

  // Opened at a moment from elsewhere, the plot takes the keyboard there.
  const { heldMs } = crosshair;
  useEffect(() => {
    if (heldMs !== null) slider.current?.focus({ preventScroll: true });
  }, [heldMs]);

  const onKeyDown = (event: KeyboardEvent) => {
    const move = MOVES[event.key]?.[event.shiftKey ? 1 : 0];
    if (move === undefined && !(event.key === 'Escape' && shown !== null)) return;
    event.preventDefault();
    event.stopPropagation();
    crosshair.onPoint(null);
    crosshair.onHold(move === undefined ? null : movedTo(load?.moments ?? [], shown?.atMs ?? null, move));
  };

  const highest = load?.moments.find(moment => moment.value === high);
  const summary = highest && load ? t('timeline.summary', { now: figure(load.moments.at(-1)!.value), high: figure(high), time: clockMinute(highest.atMs) }) : t(`timeline.${load?.unit ?? 'cpu'}`);
  const reading = shown ?? load?.moments.at(-1);
  const sourceOf = (moment: Moment, unit: Unit) => ({ moment, unit, sessions, single, toolUses: usesRead ? usesAt(uses.bins, moment.atMs) : null });
  const spoken = reading && load ? wordsOf(sourceOf(reading, load.unit)) : null;
  const newestFailure = failures.at(-1);
  const flagsFrom = frame.left + (stepsKnownFromMs === null ? HEADING_WIDTH.plain : HEADING_WIDTH.knownFrom);

  return (
    <div data-testid="timeline-plot" className="absolute inset-0">
      <Drawing testId="timeline-canvas" width={box.width} height={box.height} paint={paint} className="left-0 top-0" />

      {load && scale ? scale.ticks.filter(tick => nowValue === null || Math.abs(y(tick) - y(nowValue)) > TICK_OFF_NOW).map(tick => (
        <span key={tick} aria-hidden className={cn(WORDS_CLASS, 'tabular-nums')} style={{ left: frame.right + 10, top: y(tick) - 8 }}>{tick}</span>
      )) : null}
      {load?.record.unread.map(({ fromMs, toMs, why }) => {
        const from = x(fromMs);
        const room = x(toMs) - from;
        if (why === 'unread' || room < UNREAD_WORDS_FROM) return null;
        if (why === 'closed') return <p key={fromMs} className={cn(WORDS_CLASS, 'flex h-10 items-end whitespace-normal pb-1')} style={{ left: from + 8, width: room - 16, top: frame.foot - 44 }}>{t('computer.gap')}</p>;
        if (load.recordedFromMs === null) return null;
        return (
          <p key={fromMs} className={cn(WORDS_CLASS, 'whitespace-normal text-center')} style={{ left: from + 8, width: room - 16, top: (frame.top + frame.foot) / 2 - 16 }}>
            {/* On the ground of the plot, so no line of the scale runs through the words. */}
            <span className="inline-block bg-[color:var(--color-elevated)] px-3 py-1">
              {t('timeline.recordedFrom', { time: clockMinute(load.recordedFromMs) })}
              {window.toMs - load.recordedFromMs < GROWS_SOON_MS ? <span className="block">{t('timeline.grows')}</span> : null}
            </span>
          </p>
        );
      })}
      {tiles.map(({ index, x: left, y: top }) => (
        <span key={sessions[index]!.key} aria-hidden data-testid="timeline-area-tile" className="pointer-events-none absolute flex" style={{ left: left - 9, top: top - 9 }}>
          <SessionTile number={sessions[index]!.number} hue={sessions[index]!.hue} inverted />
        </span>
      ))}
      {nowValue === null ? null : (
        <span aria-hidden data-testid="timeline-now" className="pointer-events-none absolute flex h-5.5 items-center rounded-chip px-1.5 text-label font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-panel)]" style={{ left: frame.right + 2, top: y(nowValue) - 11, background: colour }}>{figure(nowValue)}</span>
      )}
      {waitSinceMs === null ? null : <span className="pointer-events-none absolute whitespace-nowrap text-label text-[color:var(--color-status-warning)]" style={{ right: box.width - frame.right + 8, top: frame.top + 6 }}>{t('timeline.wait')}</span>}

      <div
        ref={slider}
        role="slider"
        tabIndex={0}
        aria-label={summary}
        aria-orientation="horizontal"
        aria-valuemin={window.fromMs}
        aria-valuemax={window.toMs}
        aria-valuenow={reading?.atMs ?? window.toMs}
        aria-valuetext={spoken && reading ? [clock(reading.atMs), spoken.head, ...spoken.lines.map(({ name, value }) => `${name} ${value}`)].join(' · ') : undefined}
        data-testid="timeline-crosshair"
        className="absolute rounded-chip outline-hidden focus-visible:ring-1 focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
        style={{ left: frame.left, width: frame.width, top: frame.top - 34, height: frame.usesFoot - frame.top + 34 }}
        onPointerMove={event => {
          if (load) crosshair.onPoint(momentAt(load.moments, timeOf(frame, window, frame.left + event.nativeEvent.offsetX))?.atMs ?? null);
        }}
        onPointerLeave={() => crosshair.onPoint(null)}
        onBlur={() => crosshair.onHold(null)}
        onKeyDown={onKeyDown}
      />

      {placed.map(({ band, lane, words }) => (
        <span key={`${band.session.key}:${band.subagent ?? 0}:${band.step.seq}`} data-testid="timeline-band" data-session={band.session.number} className={cn('absolute flex h-5 items-center text-label', words.side === 'left' && 'justify-end', words.side === 'over' && 'box-content bg-[color:var(--color-elevated)] px-1.5')} style={{ left: words.left - (words.side === 'over' ? 6 : 0), width: words.width, top: frame.lanesTop + 8 + lane * LANE }}>
          <StepLine step={{ ...band.step, failed: false }} room={BAND_ROOM[size]} ink="secondary" />
        </span>
      ))}

      <h3 className={cn(WORDS_CLASS, 'font-normal')} style={{ left: frame.left, top: frame.usesTop - 26 }}>
        {usesRead ? t.rich('timeline.tools', { unit: words => <span className="opacity-85">{words}</span> }) : t('bar.off', { what: t('reads.list.label') })}
        {stepsKnownFromMs === null ? null : <span className="ml-3">{t('field.knownFrom', { time: clockMinute(stepsKnownFromMs) })}</span>}
      </h3>
      {usesRead ? <span aria-hidden className={cn(WORDS_CLASS, 'tabular-nums')} style={{ left: frame.right + 10, top: frame.usesTop - 8 }}>{t('timeline.uses', { count: uses.top })}</span> : null}
      {failures.map(atMs => (
        <span key={atMs} data-testid="timeline-failure" title={`${t('timeline.failed')} · ${clock(atMs)}`} className="absolute size-2 rotate-45 bg-[color:var(--color-status-danger)]" style={{ left: x(atMs) - 4, top: frame.usesTop - (x(atMs) > flagsFrom ? 22 : 9) }} />
      ))}
      {newestFailure === undefined || x(newestFailure) < flagsFrom ? null : (
        <span aria-hidden className="pointer-events-none absolute whitespace-nowrap text-label font-[var(--font-weight-emphasis)] text-[color:var(--workshop-act-text)]" style={{ top: frame.usesTop - 26, ...(x(newestFailure) > frame.right - FLAG_WORDS ? { right: box.width - x(newestFailure) + 10 } : { left: x(newestFailure) + 10 }) }}>{t('timeline.failed')}</span>
      )}
      {commits.map(({ atMs, count }, index) => {
        const at = x(atMs);
        const next = commits[index + 1];
        const spelled = at > flagsFrom && (next === undefined || x(next.atMs) - at > FLAG_WORDS) && !failures.some(failure => x(failure) > at - 8 && x(failure) < at + FLAG_WORDS);
        const words = t('timeline.commits', { count });
        return (
          <span key={atMs} data-testid="timeline-commit" title={`${words} · ${clock(atMs)}`} className={cn('absolute flex items-center whitespace-nowrap border-l-2 border-[color:var(--work-session-more)] pl-1.5 text-label text-[color:var(--color-text-secondary)]', spelled ? 'h-4.5' : 'h-2')} style={{ left: at - 1, top: frame.usesTop - (spelled ? 26 : 8) }}>
            <span className={cn(!spelled && 'sr-only')}>{words}</span>
          </span>
        );
      })}

      {timeLabelsOf(window).map((atMs, index, all) => {
        const at = x(atMs);
        if (crossX !== null && Math.abs(at - crossX) < TIME_OFF_CROSSHAIR) return null;
        const place = index === 0 ? '' : index === all.length - 1 ? '-translate-x-full' : '-translate-x-1/2';
        return <span key={index} aria-hidden data-testid="timeline-time" className={cn(WORDS_CLASS, 'tabular-nums', place)} style={{ left: at, top: frame.usesFoot + 10 }}>{window.growing && window.minutes === 5 ? clock(atMs) : clockMinute(atMs)}</span>;
      })}

      <PeakPlates
        plates={plates}
        colour={colour}
        away={shown !== null && crosshair.pointedMs === null}
        faded={shown !== null}
        onHold={crosshair.onHold}
        onSession={onSession}
      />

      {shown && load && crossX !== null ? (
        <>
          <i aria-hidden className="pointer-events-none absolute w-px" style={{ left: crossX, top: frame.top - 34, height: frame.usesFoot - frame.top + 34, background: 'repeating-linear-gradient(to bottom, var(--color-text-tertiary) 0 3px, transparent 3px 6px)' }} />
          <i aria-hidden className="pointer-events-none absolute size-2.5 rounded-full border-2 border-[color:var(--color-canvas)]" style={{ left: crossX - 4.5, top: y(shown.value) - 5, background: colour }} />
          <MomentCard {...sourceOf(shown, load.unit)} x={crossX} frame={frame} />
          <span aria-hidden data-testid="timeline-crosshair-time" className="pointer-events-none absolute flex h-5.5 w-14.5 items-center justify-center rounded-chip bg-[color:var(--color-elevated)] text-label tabular-nums text-[color:var(--color-text-primary)]" style={{ left: Math.max(frame.left, Math.min(crossX - 29, frame.right - 58)), top: frame.usesFoot + 6 }}>
            <span className="absolute inset-0 rounded-chip bg-[color:var(--color-overlay-3)]" />
            <span className="relative">{clock(shown.atMs)}</span>
          </span>
        </>
      ) : null}
    </div>
  );
}

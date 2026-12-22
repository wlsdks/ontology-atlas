import { useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { writeStepsRead } from '@/shared/lib/work-status/use-steps-read';

import type { MonitorSession } from '../../../model/monitor-view';
import { SessionTile } from '../../SessionTile';
import type { FieldPointing } from './field-pointing';

const WINDOW_MINUTES = 15;
/** What gives way as the row runs out of room, in this order. */
const FULL = 0;
const NO_WINDOW = 1;
const NO_UNIT = 2;
const SHORT_RING = 3;
const NO_HEADING = 4;
const SHORT_NUMBER = 5;
const GAP_CLASS = ['gap-4', 'gap-3.5', 'gap-3', 'gap-3', 'gap-2.25', 'gap-2.25'];
const QUIET_BUTTON =
  'flex-none rounded-chip bg-[color:var(--color-elevated)] [background-image:linear-gradient(var(--color-overlay-3),var(--color-overlay-3))] text-label leading-label text-[color:var(--color-text-primary)] hover:text-[color:var(--color-text-secondary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

const Sign = ({ children, words }: { children: ReactNode; words?: string }) => (
  <span className="flex flex-none items-center gap-0.75 whitespace-nowrap">
    <svg aria-hidden viewBox="0 0 22 22" className="size-5 flex-none text-[color:var(--work-session-more)]">{children}</svg>
    {words}
  </span>
);

export interface FieldLegendProps {
  filesPerDot: number;
  /** The sessions with a light on the field. */
  sessions: readonly MonitorSession[];
  /** The one session shown; `null` for all. */
  only: MonitorSession | null;
  hasSessions: boolean;
  steps: 'read' | 'off' | 'none';
  /** The hour and minute the steps are known from, when that is not the whole window. */
  knownFrom: string | null;
  /** Lit files past those drawn. */
  more: number;
  /** Worktrees not drawn in full. */
  leftOut: number;
  twice: { count: number; open: boolean; onToggle: () => void; panelId: string };
  twiceDoor: Ref<HTMLDivElement>;
  pointing: FieldPointing;
  onPress: (session: string) => void;
}

/** What the field shows and what its marks mean, in one row that lets go of words as it narrows. */
export function FieldLegend(props: FieldLegendProps) {
  const { filesPerDot, sessions, only, hasSessions, steps, knownFrom, more, leftOut, twice, twiceDoor, pointing, onPress } = props;
  const t = useTranslations('workStatus');
  const row = useRef<HTMLDivElement>(null);
  const leftOutWords = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = row.current;
    if (!element) return undefined;
    const resized = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    resized.observe(element);
    return () => resized.disconnect();
  }, []);
  const several = filesPerDot > 1;
  const said = `${width}|${filesPerDot}|${sessions.map(session => session.number).join()}|${only?.number}|${knownFrom}|${more}|${leftOut}|${twice.count}|${steps}|${hasSessions}`;
  const [fit, setFit] = useState({ said: '', level: FULL });
  const level = fit.said === said ? fit.level : FULL;
  useLayoutEffect(() => {
    // Words cut short leave the row itself no wider than its place.
    const isTight = [row.current, leftOutWords.current].some(part => part !== null && part.scrollWidth > part.clientWidth);
    if (isTight && level < SHORT_NUMBER) setFit({ said, level: level + 1 });
  }, [said, level]);

  const unit = several ? t('field.manyFiles', { count: filesPerDot }) : t('field.oneFile');
  const hued = sessions.filter(session => session.hue !== null);
  const isWithoutHeading = level >= NO_HEADING;
  const heading = only ? t('field.headingOne', { number: only.number }) : t('field.heading');
  const span = knownFrom ? t('field.knownFrom', { time: knownFrom }) : t('field.window', { minutes: WINDOW_MINUTES });
  // What was left out takes the words' place, but never what a dot is while it is several files.
  const words = leftOut > 0 ? [several ? unit : null].filter(Boolean) : [
    several || level < NO_UNIT || isWithoutHeading || !hasSessions ? unit : null,
    level < NO_WINDOW && hasSessions ? span : null,
    level < NO_WINDOW && more > 0 ? t('field.moreFiles', { count: more }) : null,
  ].filter(Boolean);

  if (hasSessions && steps === 'off') {
    return (
      <div className="flex h-7 items-center gap-3 px-1.5 text-body leading-body text-[color:var(--color-text-secondary)]">
        <span className="min-w-0 flex-1 truncate">{t('field.stepsOff')}</span>
        <button type="button" data-testid="field-steps-on" onClick={() => writeStepsRead(true)} className={cn(QUIET_BUTTON, 'h-7 px-3 text-body leading-body')}>{t('reads.turnOn')}</button>
      </div>
    );
  }
  return (
    <div ref={row} data-testid="field-legend" data-level={level} className={cn('flex h-7 items-center overflow-hidden px-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]', GAP_CLASS[level])}>
      {isWithoutHeading || !hasSessions ? null : <h2 className="flex-none whitespace-nowrap text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{heading}</h2>}
      {words.length > 0 ? <span className="flex-none whitespace-nowrap text-body leading-body">{words.join(', ')}</span> : null}
      {leftOut > 0 ? <span ref={leftOutWords} data-testid="field-left-out" title={t('field.leftOut', { count: leftOut })} className="min-w-24 truncate text-body leading-body text-[color:var(--color-text-secondary)]">{t('field.leftOutShort', { count: leftOut })}</span> : null}
      <span className="min-w-0 flex-1" />
      {sessions.length > 0 ? (
        <span aria-hidden className="flex flex-none items-center gap-1.5 whitespace-nowrap">
          <span className="flex items-center gap-0.75">
            {hued.map(session => (
              <button key={session.key} type="button" tabIndex={-1} onClick={() => onPress(session.key)} onPointerEnter={() => pointing.pointAt(session.key)} onPointerLeave={() => pointing.pointAt(null)} className="flex">
                <SessionTile number={session.number} hue={session.hue} />
              </button>
            ))}
            {hued.length < sessions.length ? <span className="grid h-4.5 w-6.5 place-items-center rounded-chip bg-[color:var(--work-session-more)] text-label font-[var(--font-weight-strong)] text-[color:var(--color-panel)]">6+</span> : null}
          </span>
          {level < SHORT_NUMBER ? t('field.number') : t('tab.sessions')}
        </span>
      ) : null}
      {hasSessions && steps === 'read' ? (
        <>
          <Sign words={t('field.recent')}>
            <defs>
              <radialGradient id="field-legend-glow">
                <stop offset="0" stopColor="currentColor" stopOpacity="0.8" />
                <stop offset="1" stopColor="currentColor" stopOpacity="0" />
              </radialGradient>
            </defs>
            <circle cx="11" cy="11" r="11" fill="url(#field-legend-glow)" />
            <circle cx="11" cy="11" r="3" className="fill-[color:var(--color-text-primary)]" />
          </Sign>
          <Sign words={t('field.read')}><circle cx="11" cy="11" r="3" fill="currentColor" /></Sign>
        </>
      ) : null}
      <Sign words={t('field.changed')}><rect x="7.4" y="7.4" width="7.2" height="7.2" rx="1" fill="currentColor" /></Sign>
      {twice.count > 0 ? (
        <div ref={twiceDoor} className="flex flex-none items-center gap-2">
          <Sign words={level < SHORT_RING ? t('field.twice') : undefined}>
            <circle cx="11" cy="11" r="2.4" fill="currentColor" />
            <circle cx="11" cy="11" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" />
          </Sign>
          <button type="button" data-testid="field-see-twice" aria-expanded={twice.open} aria-controls={twice.panelId} onClick={twice.onToggle} className={cn(QUIET_BUTTON, 'h-6 px-2.25')}>
            {level < SHORT_RING ? t('field.seeTwice', { count: twice.count }) : t('field.twiceShort', { count: twice.count })}
          </button>
        </div>
      ) : null}
    </div>
  );
}

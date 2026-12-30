import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { StepLine } from '@/shared/ui/step-line/step-line';
import { type MonitorSession, SessionTile } from '@/widgets/work-monitor';
import { PLATE_HEIGHT, type PlacedPlate } from './timeline-layout';
import type { Holder } from './timeline-series';
import type { SessionStep } from '../../model/steps';
import { figure } from './timeline-words';
import { clock } from '../../model/clock';

export interface PeakWords {
  /** Nobody when no session held a quarter, and on one session's own chart. */
  holders: readonly Holder[];
  command: SessionStep | null;
}

/** Characters of a command on a plate. */
export const PLATE_ROOM = 38;

const FOCUS_CLASS = 'outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

interface PeakPlatesProps {
  plates: readonly (PlacedPlate & PeakWords)[];
  colour: string;
  /** A key or a press holds the crosshair, so the plates are away. */
  away: boolean;
  /** The pointer moves the crosshair; a plate shows again where the pointer reaches it. */
  faded: boolean;
  onHold: (atMs: number) => void;
  onSession: (session: MonitorSession, atMs: number) => void;
}

/** The climbs by name: the value, who held it, and what they ran then. */
export function PeakPlates({ plates, colour, away, faded, onHold, onSession }: PeakPlatesProps) {
  const t = useTranslations('workStatus');
  return (
    <div className={cn(away && 'invisible', faded && 'opacity-0')}>
      {plates.map(({ peak, x, y, left, top, width, whole, holders, command }) => {
        const { atMs, value } = peak.moment;
        const words = peak.high ? t('timeline.peak', { value: figure(value) }) : figure(value);
        const ran = whole && command ? <span className="min-w-0"><StepLine step={command.step} room={PLATE_ROOM} ink="secondary" /></span> : null;
        return (
          <div key={atMs}>
            <i aria-hidden className="pointer-events-none absolute w-0.5 bg-[color:var(--color-text-secondary)]" style={{ left: x - 0.75, top: top + PLATE_HEIGHT, height: Math.max(0, y - 5 - top - PLATE_HEIGHT), width: 1.5 }} />
            <i aria-hidden className="pointer-events-none absolute size-2.5 rounded-full border-2 border-[color:var(--color-canvas)]" style={{ left: x - 5, top: y - 5, background: colour }} />
            <div
              data-testid="timeline-peak"
              data-high={peak.high || undefined}
              className="absolute flex items-center gap-2 whitespace-nowrap rounded-card bg-[color:var(--color-elevated)] px-2 text-label"
              style={{ left, top, width, height: PLATE_HEIGHT }}
            >
              <button type="button" aria-label={`${words} · ${clock(atMs)}`} onClick={() => onHold(atMs)} className={cn('absolute inset-0 rounded-card bg-[color:var(--color-overlay-3)] hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)} />
              <b className="pointer-events-none relative text-body leading-body font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-text-primary)]">{words}</b>
              {holders.map(holder => (
                <span key={holder.session.key} className="pointer-events-none relative flex min-w-0 items-center gap-1.5">
                  <button type="button" title={holder.session.name} aria-label={holder.session.name} onClick={() => onSession(holder.session, atMs)} className={cn('pointer-events-auto flex flex-none rounded-chip', FOCUS_CLASS)}>
                    <SessionTile number={holder.session.number} hue={holder.session.hue} size={16} />
                  </button>
                  {holders.length > 1 ? <span className="tabular-nums text-[color:var(--color-text-primary)]">{figure(holder.value)}</span> : null}
                  {command && holder.session.key === command.session.key ? ran : null}
                </span>
              ))}
              {holders.length === 0 && ran ? <span className="pointer-events-none relative min-w-0">{ran}</span> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

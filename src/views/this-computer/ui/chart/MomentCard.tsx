import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { MonitorSession } from '@/widgets/work-monitor';
import { SessionTile } from '@/widgets/work-monitor';
import type { PlotFrame } from './timeline-layout';
import { NAMED_FROM, type Moment } from './timeline-series';
import type { Unit } from '../../model/chart-choice';
import { totalOf } from './timeline-work';
import { figure } from './timeline-words';
import { clock } from '../../model/clock';

const WIDTH = 264;
const SESSIONS_NAMED = 5;

function Line({ mark, name, value }: { mark?: ReactNode; name: string; value: string }) {
  return (
    <div className="flex h-6 items-center gap-2">
      {mark}
      <dt className="min-w-0 flex-1 truncate text-[color:var(--color-text-secondary)]">{name}</dt>
      <dd className="tabular-nums text-[color:var(--color-text-primary)]">{value}</dd>
    </div>
  );
}

interface MomentLine {
  key: string;
  /** `null`: no session's. */
  session: MonitorSession | null;
  name: string;
  value: string;
}

interface MomentSource {
  moment: Moment;
  unit: Unit;
  /** In the order of the moment's parts. */
  sessions: readonly MonitorSession[];
  single: boolean;
  /** `null`: not read. */
  toolUses: number | null;
}

/** What was in use at one moment and by whom: drawn on the card, and spoken by the crosshair. */
export function useMomentWords(): (source: MomentSource) => { head: string; lines: MomentLine[] } {
  const t = useTranslations('workStatus');
  const asIs = (words: string) => words;
  return ({ moment, unit, sessions, single, toolUses }) => {
    const used = sessions
      .map((session, index) => ({ session, value: moment.parts[index]! }))
      .filter(({ value }) => value >= NAMED_FROM)
      .sort((a, b) => b.value - a.value)
      .slice(0, SESSIONS_NAMED);
    return {
      head: unit === 'cpu' ? t.markup('computer.rowCores', { cores: figure(moment.value), value: asIs, unit: asIs }) : t.markup('computer.rowMemory', { gb: figure(moment.value), value: asIs, unit: asIs }),
      lines: [
        ...used.map(({ session, value }): MomentLine => ({ key: session.key, session, name: session.name, value: figure(value) })),
        ...(single ? [] : [{ key: 'outside', session: null, name: t('resources.outsidePrograms'), value: figure(Math.max(0, moment.value - totalOf(moment.parts))) }]),
        ...(toolUses === null ? [] : [{ key: 'tools', session: null, name: t('timeline.toolsColumn'), value: t('timeline.uses', { count: toolUses }) }]),
      ],
    };
  };
}

interface MomentCardProps extends MomentSource {
  x: number;
  frame: PlotFrame;
}

/** What was in use at the crosshair, and by whom. */
export function MomentCard({ x, frame, ...source }: MomentCardProps) {
  const { head, lines } = useMomentWords()(source);
  const { moment } = source;
  const left = x + WIDTH + 20 > frame.right ? x - WIDTH - 14 : x + 14;
  return (
    <div
      aria-hidden
      data-testid="timeline-card"
      className="pointer-events-none absolute z-10 rounded-panel border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] px-3 pb-2 pt-2.5 text-body leading-body shadow-[var(--shadow-elevation-2)]"
      style={{ left: Math.max(frame.left, left), top: frame.top + 8, width: WIDTH }}
    >
      <p className="mb-1.5 flex justify-between gap-3 tabular-nums">
        <span className="text-[color:var(--color-text-tertiary)]">{clock(moment.atMs)}</span>
        <b className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
          {head}
        </b>
      </p>
      <dl>
        {lines.map(({ key, session, name, value }) => (
          <Line key={key} name={name} value={value} mark={session ? <SessionTile number={session.number} hue={session.hue} size={16} /> : key === 'outside' ? <i className="size-4 rounded-chip bg-[color:var(--work-unheld)]" /> : null} />
        ))}
      </dl>
    </div>
  );
}

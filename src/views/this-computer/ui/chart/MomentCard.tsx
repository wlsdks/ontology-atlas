import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { SessionTile, type MonitorSession } from '@/widgets/work-monitor';

import type { Unit } from '../../model/chart-choice';
import { clock } from '../../model/clock';
import { NAMED_FROM, type Moment } from '../../model/record';

const WIDTH = 264;
const OFF_THE_LINE = 14;
const SESSIONS_NAMED = 5;

const figure = (value: number) => value.toFixed(1);

function Line({ mark, name, value }: { mark?: ReactNode; name: string; value: string }) {
  return (
    <div className="flex h-6 items-center gap-2">
      {mark}
      <dt className="min-w-0 flex-1 truncate text-[color:var(--color-text-secondary)]">{name}</dt>
      <dd className="text-[color:var(--color-text-primary)]">{value}</dd>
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

export interface MomentSource {
  moment: Moment;
  unit: Unit;
  /** In the order of the moment's parts. */
  sessions: readonly MonitorSession[];
  /** `null`: not read. */
  toolUses: number | null;
}

/** What was in use at one moment and by whom: drawn on the card, and spoken by the crosshair. */
export function useMomentWords(): (source: MomentSource) => { head: string; lines: MomentLine[] } {
  const t = useTranslations('workStatus');
  const asIs = (words: string) => words;
  return ({ moment, unit, sessions, toolUses }) => {
    const used = sessions
      .map((session, index) => ({ session, value: moment.parts[index]! }))
      .filter(({ value }) => value >= NAMED_FROM)
      .sort((a, b) => b.value - a.value)
      .slice(0, SESSIONS_NAMED);
    const outside = moment.value - moment.parts.reduce((sum, part) => sum + part, 0);
    return {
      head: unit === 'cpu' ? t.markup('computer.rowCores', { cores: figure(moment.value), value: asIs, unit: asIs }) : t.markup('computer.rowMemory', { gb: figure(moment.value), value: asIs, unit: asIs }),
      lines: [
        ...used.map(({ session, value }): MomentLine => ({ key: session.key, session, name: session.name, value: figure(value) })),
        { key: 'outside', session: null, name: t('resources.outsidePrograms'), value: figure(Math.max(0, outside)) },
        ...(toolUses === null ? [] : [{ key: 'tools', session: null, name: t('timeline.toolsColumn'), value: t('timeline.uses', { count: toolUses }) }]),
      ],
    };
  };
}

/** What was in use at the crosshair, and by whom, on the side of the line that has room between `from` and `to`. */
export function MomentCard({ x, from, to, top, ...source }: MomentSource & { x: number; from: number; to: number; top: number }) {
  const { head, lines } = useMomentWords()(source);
  const right = x + OFF_THE_LINE;
  return (
    <div aria-hidden data-testid="timeline-card" style={{ left: right + WIDTH > to ? Math.max(from, x - OFF_THE_LINE - WIDTH) : right, top, width: WIDTH }}
      className="pointer-events-none absolute z-10 rounded-panel border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] px-3 pb-2 pt-2.5 text-body leading-body shadow-[var(--shadow-elevation-2)]">
      <p className="mb-1.5 flex justify-between gap-3">
        <span className="text-[color:var(--color-text-tertiary)]">{clock(source.moment.atMs)}</span>
        <b className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{head}</b>
      </p>
      <dl>
        {lines.map(({ key, session, name, value }) => (
          <Line key={key} name={name} value={value} mark={session ? <SessionTile number={session.number} hue={session.hue} size={16} /> : key === 'outside' ? <i className="size-4 rounded-micro bg-(--work-part-unheld)" /> : null} />
        ))}
      </dl>
    </div>
  );
}

import { useMemo, useRef, type ReactNode } from 'react';
import { Monitor as ComputerMark } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { LoadHistory, Usage } from '@/shared/lib/work-status/signals/load-history';
import { pidOfAgentKey } from '@/shared/lib/work-status/signals/running-board';

import type { Monitor, MonitorSession } from '../../model/monitor-view';
import { SessionTile } from '../SessionTile';
import { Drawing, useBox } from './Drawing';
import { hueToken, paintSpark } from './paint-plot';
import { LIST_WIDTH, type TimelineSize } from './timeline-layout';
import { momentsIn, recordOf, windowOf, type LoadRecord, type TimeWindow } from './timeline-series';
import { figure } from './timeline-words';

const ROW_AT_MOST: Record<TimelineSize, number> = { s: 104, m: 104, w: 120 };
const ROW_AT_LEAST = 32;
/** With the load switched off no row has a figure: a name line and its air. */
const ROW_OF_NAME = 44;
const FULL_FROM = 80;
const FULL_ROWS_UP_TO = 5;
const LIST_AIR = 24;
const SPARK_HEIGHT = 33;
const SPARK_SIDES = 116;
const BYTES_PER_GB = 1024 ** 3;

export function ComputerTile({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn('inline-grid size-4.5 shrink-0 place-items-center rounded-chip bg-[color:var(--work-session-more)] text-[color:var(--color-panel)]', className)}>
      <ComputerMark className="size-3" strokeWidth={2.25} />
    </span>
  );
}

interface RowProps {
  selected: boolean;
  onSelect: () => void;
  tile: ReactNode;
  name: string;
  usage: Usage | null;
  old: boolean;
  height: number;
  size: TimelineSize;
  spark: { record: LoadRecord; window: TimeWindow; top: number; token: string };
}

function WatchRow({ selected, onSelect, tile, name, usage, old, height, size, spark }: RowProps) {
  const t = useTranslations('workStatus.computer');
  const { record, window, top, token } = spark;
  const width = LIST_WIDTH[size] - SPARK_SIDES;
  const paint = useMemo(() => paintSpark(record, window, top, token, width, SPARK_HEIGHT), [record, window, top, token, width]);
  const full = height >= FULL_FROM;
  const chunks = {
    value: (words: ReactNode) => <b className={cn('text-right font-[var(--font-weight-emphasis)]', old ? 'text-[color:var(--color-text-tertiary)]' : 'text-[color:var(--color-text-primary)]')}>{words}</b>,
    unit: (words: ReactNode) => <span className="text-label text-[color:var(--color-text-tertiary)]">{words}</span>,
  };
  const cores = usage?.cores ?? null;
  return (
    <li style={{ height }} className="pb-1">
      <button
        type="button"
        aria-current={selected || undefined}
        data-testid="timeline-watch"
        onClick={onSelect}
        className={cn(
          'relative block h-full w-full rounded-panel text-left outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
          selected ? 'bg-[color:var(--color-elevated)]' : 'hover:bg-[color:var(--color-overlay-1)]',
        )}
      >
        <span className={cn('absolute left-3 flex items-center gap-2', full ? 'right-3 top-3' : cn('top-1/2 -translate-y-1/2', usage ? 'right-19' : 'right-3'))}>
          {tile}
          <span className="truncate font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]" title={name}>{name}</span>
        </span>
        {full ? <Drawing width={width} height={SPARK_HEIGHT} paint={paint} className="left-3 top-11" /> : null}
        {usage ? (
          <span className={cn('absolute right-3 grid grid-cols-[auto_auto] items-baseline gap-x-1 tabular-nums', full ? 'top-9.5' : 'top-1/2 -translate-y-1/2')}>
            {cores === null ? null : t.rich('rowCores', { cores: figure(cores), ...chunks })}
            {full ? t.rich('rowMemory', { gb: figure(usage.memoryBytes / BYTES_PER_GB), ...chunks }) : null}
          </span>
        ) : null}
      </button>
    </li>
  );
}

/** The newest figures, and whether the page has read nothing since. */
function newestUsage(history: LoadHistory) {
  const moment = history.moments.findLast(each => !('missing' in each));
  return moment && !('missing' in moment) ? { ...moment, old: history.moments.at(-1) !== moment } : null;
}

/** This computer first, then every session, each with its last fifteen minutes on this computer's scale. */
export function WatchList({ monitor, size }: { monitor: Monitor; size: TimelineSize }) {
  const t = useTranslations('workStatus.computer');
  const { sessions, load, nowMs, selected, go } = monitor;
  const { history } = load;
  const list = useRef<HTMLUListElement>(null);
  const box = useBox(list);
  const sparks = useMemo(() => {
    const window = windowOf(history, nowMs, 15);
    const computer = recordOf(history, [], null, 'cpu', window);
    const top = Math.max(2, ...momentsIn(computer, window).map(({ value }) => value));
    return { window, top, computer, sessions: sessions.map(session => recordOf(history, sessions, session, 'cpu', window)) };
  }, [history, nowMs, sessions]);
  const newest = newestUsage(history);
  const rows = sessions.length + 1;
  const share = Math.floor(((box?.height ?? 0) - LIST_AIR) / rows);
  const tallest = !monitor.switches.load ? ROW_OF_NAME : rows > FULL_ROWS_UP_TO + 1 ? share : ROW_AT_MOST[size];
  const height = Math.max(ROW_AT_LEAST, Math.min(tallest, share));
  const row = { height, size, old: newest?.old ?? false };
  const usageOf = ({ agent, endedAtMs }: MonitorSession) => {
    const pid = pidOfAgentKey(agent.key);
    return endedAtMs === null && pid !== null ? (newest?.sessions.get(pid) ?? null) : null;
  };
  return (
    <ul ref={list} data-testid="timeline-watch-list" className="scrollbar-subtle flex-none overflow-y-auto pb-2 pl-2 pt-4 text-body leading-body" style={{ width: LIST_WIDTH[size] }}>
      {box === null ? null : (
        <>
          <WatchRow {...row} selected={selected === null} onSelect={() => go.select(null)} tile={<ComputerTile />} name={t('name')} usage={newest?.mac ?? null} spark={{ record: sparks.computer, window: sparks.window, top: sparks.top, token: '--color-text-secondary' }} />
          {sessions.map((session, index) => (
            <WatchRow
              key={session.key}
              {...row}
              selected={selected?.key === session.key}
              onSelect={() => go.select(session.key)}
              tile={<SessionTile number={session.number} hue={session.hue} />}
              name={session.name}
              usage={usageOf(session)}
              spark={{ record: sparks.sessions[index]!, window: sparks.window, top: sparks.top, token: hueToken(session.hue) }}
            />
          ))}
        </>
      )}
    </ul>
  );
}

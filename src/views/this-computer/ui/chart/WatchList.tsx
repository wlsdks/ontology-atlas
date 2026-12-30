import { useMemo, type ReactNode } from 'react';
import { Monitor as ComputerMark } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { LoadHistory, Usage } from '@/shared/lib/work-status/signals/load-history';
import { pidOfAgentKey } from '@/shared/lib/work-status/signals/running-board';

import type { Monitor, MonitorSession } from '@/widgets/work-monitor';
import { SessionTile } from '@/widgets/work-monitor';
import { Drawing } from './Drawing';
import { hueToken, paintSpark } from './paint-plot';
import { sessionCardsOf } from './session-cards';
import { momentsIn, recordOf, windowOf, type LoadRecord, type TimeWindow } from './timeline-series';
import { figure } from './timeline-words';

/** The cards share the whole width, but a few of them do not grow past this. */
const WIDEST_CARD_REM = 20;
const SPARK = { width: 72, height: 20 };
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
  spark: { record: LoadRecord; window: TimeWindow; top: number; token: string };
}

function WatchCard({ selected, onSelect, tile, name, usage, old, spark: { record, window, top, token } }: RowProps) {
  const t = useTranslations('workStatus.computer');
  const paint = useMemo(() => paintSpark(record, window, top, token, SPARK.width, SPARK.height), [record, window, top, token]);
  const chunks = {
    value: (words: ReactNode) => <b className={cn('font-[var(--font-weight-emphasis)]', old ? 'text-[color:var(--color-text-tertiary)]' : 'text-[color:var(--color-text-secondary)]')}>{words}</b>,
    unit: (words: ReactNode) => <span>{words}</span>,
  };
  const cores = usage?.cores ?? null;
  return (
    <li className="flex">
      <button
        type="button"
        aria-current={selected || undefined}
        data-testid="timeline-watch"
        onClick={onSelect}
        className={cn(
          'flex min-w-0 flex-1 flex-col justify-center gap-1.5 rounded-card border px-3 text-left outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
          selected ? 'border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-2)]' : 'border-[color:var(--color-divider)] hover:bg-[color:var(--color-overlay-2)]',
        )}
      >
        <span className="flex h-5 w-full items-center gap-2">
          {tile}
          <span className={cn('truncate font-[var(--font-weight-emphasis)]', selected ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')} title={name}>{name}</span>
        </span>
        <span className="relative flex h-5 w-full items-center gap-2.5 whitespace-nowrap text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">
          {cores === null ? null : <span>{t.rich('rowCores', { cores: figure(cores), ...chunks })}</span>}
          {usage ? <span>{t.rich('rowMemory', { gb: figure(usage.memoryBytes / BYTES_PER_GB), ...chunks })}</span> : null}
          <Drawing {...SPARK} paint={paint} className="right-0 top-0" />
        </span>
      </button>
    </li>
  );
}

/** The newest figures, and whether the page has read nothing since. */
function newestUsage(history: LoadHistory) {
  const moment = history.moments.findLast(each => !('missing' in each));
  return moment && !('missing' in moment) ? { ...moment, old: history.moments.at(-1) !== moment } : null;
}

/** What the chart can show, over it: this computer first, then every session, a continued task once, each with its last fifteen minutes on this computer's scale. */
/** `endsOnArea`: the steps stand open under it, so its cards end where their box does. */
export function WatchList({ monitor, endsOnArea }: { monitor: Monitor; endsOnArea: boolean }) {
  const t = useTranslations('workStatus.computer');
  const { sessions, load, nowMs, selected, go } = monitor;
  const { history } = load;
  const cards = useMemo(() => sessionCardsOf(sessions, selected?.key ?? null), [sessions, selected?.key]);
  const sparks = useMemo(() => {
    const window = windowOf(history, nowMs, 15);
    const computer = recordOf(history, [], null, 'cpu', window);
    const top = Math.max(2, ...momentsIn(computer, window).map(({ value }) => value));
    return { window, top, computer, sessions: cards.map(session => recordOf(history, sessions, session, 'cpu', window)) };
  }, [cards, history, nowMs, sessions]);
  const newest = newestUsage(history);
  const old = newest?.old ?? false;
  const usageOf = ({ agent, endedAtMs }: MonitorSession) => {
    const pid = pidOfAgentKey(agent.key);
    return endedAtMs === null && pid !== null ? (newest?.sessions.get(pid) ?? null) : null;
  };
  return (
    <ul data-testid="timeline-watch-list" className={cn('scrollbar-subtle grid max-h-39 flex-none auto-rows-[4rem] grid-cols-[repeat(auto-fit,minmax(12.5rem,1fr))] gap-2 overflow-y-auto pl-5 pt-4 text-body leading-body', endsOnArea ? 'pr-(--area-gap)' : 'pr-5')} style={{ maxWidth: `${(sessions.length + 1) * WIDEST_CARD_REM}rem` }}>
      <WatchCard old={old} selected={selected === null} onSelect={() => go.select(null)} tile={<ComputerTile />} name={t('name')} usage={newest?.mac ?? null} spark={{ record: sparks.computer, window: sparks.window, top: sparks.top, token: '--color-text-secondary' }} />
      {cards.map((session, index) => (
        <WatchCard
          key={session.key}
          old={old}
          selected={selected?.key === session.key}
          onSelect={() => go.select(session.key)}
          tile={<SessionTile number={session.number} hue={session.hue} />}
          name={session.name}
          usage={usageOf(session)}
          spark={{ record: sparks.sessions[index]!, window: sparks.window, top: sparks.top, token: hueToken(session.hue) }}
        />
      ))}
    </ul>
  );
}

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { LiveAnnouncer } from '@/shared/ui';
import { leaveQuestion, portLinesOf, useLastSamples, useServerStops, type Monitor } from '@/widgets/work-monitor';

import { appGroupsOf, factOf, inTabOrder, portOf } from '../../model/ports';
import { useBox } from '../chart/Drawing';
import { LoadOff } from '../LoadOff';
import { AppCells } from './AppCells';
import { PortCells } from './PortCells';
import { PortField } from './PortField';
import { ServerRows } from './ServerRows';
import { usePortsTried } from './use-ports-tried';

/** From this width on eight cells stand in a row and the clock has its 456 px beside port, name and press. */
const WIDE = 1140;
const BESIDE_THE_CLOCK = 180 + 300 + 220;

interface PortsTabProps {
  monitor: Monitor;
  /** The opened port. */
  port?: number;
  onPort?: (port: number | null) => void;
}

/** Which program has a port, and the stop of a server of this repository. */
export function PortsTab({ monitor, port: opened, onPort }: PortsTabProps) {
  const t = useTranslations('workStatus');
  const { load, root, nowMs, visible } = monitor;
  const { latest, isStale, offersStand } = useLastSamples(monitor);
  const [text, setText] = useState(opened === undefined ? '' : String(opened));
  const page = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const box = useBox(content);
  const isOff = load.status === 'off';
  const typed = portOf(text);
  const tried = usePortsTried(latest, typed, visible && !isOff);
  const sessions = monitor.sessions.filter((session) => session.endedAtMs === null);
  const lines = load.namesGone || !latest?.ports ? null : portLinesOf(latest.ports, sessions);
  const stops = useServerStops({ root, list: page, lines, begunAfterMs: load.begunAfterMs, offersStand, nowMs });
  useEffect(() => leaveQuestion, []);

  if (isOff) return <LoadOff />;
  const hasFailed = load.status === 'failed' || isStale;
  const width = box?.width ?? 0;
  const isWide = width >= WIDE;
  const fact = (port: number) => factOf(port, lines ?? [], tried);
  const notRead = latest === null && !hasFailed ? t('computer.verdict.first') : t('bar.unread', { what: t('resources.ports') });
  return (
    <div ref={page} data-testid="computer-ports" className="scrollbar-subtle min-h-0 flex-1 overflow-y-auto px-8 pb-6 text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">
      <div ref={content}>
        <div className="sticky top-0 z-10 bg-[color:var(--color-canvas)] pb-3 pt-7">
          <PortField text={text} port={typed} fact={typed === null ? null : fact(typed)} stops={stops} onText={setText} />
        </div>
        {hasFailed ? <p className="pb-2 text-[color:var(--color-text-tertiary)]">{t('tower.failed')}</p> : null}
        {box === null ? null : (
          <div className={cn(hasFailed && 'opacity-55')}>
            <PortCells factOf={fact} typed={typed} perRow={isWide ? 8 : 4} onPick={(port) => {
              const next = port === typed ? null : port;
              setText(next === null ? '' : String(next));
              onPort?.(next);
            }} />
            <div className="-mx-8 mt-9 border-t border-[color:var(--color-divider)] px-8 pt-4.5">
              <ServerRows servers={stops.servers && inTabOrder(stops.servers)} notRead={notRead} stops={stops} typed={typed} nowMs={nowMs} timeWidth={isWide ? width - BESIDE_THE_CLOCK : 0} />
              {lines ? <AppCells groups={appGroupsOf(lines)} width={width} most={isWide ? 5 : 3} typed={typed} /> : null}
            </div>
          </div>
        )}
      </div>
      <LiveAnnouncer message={stops.announced} />
    </div>
  );
}

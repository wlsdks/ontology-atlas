import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { writeLoadRead } from '@/shared/lib/preferences/work-status-preferences';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { useViewportBelow } from '@/shared/lib/use-viewport-below';
import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { Button, EmptyState } from '@/shared/ui';

import type { Monitor } from '../../model/monitor-view';
import { heldSamples, NO_SAMPLES } from '../bar/computer-vitals';
import { portLinesOf } from './port-lines';
import { PortList } from './PortList';
import { ProgramList } from './ProgramList';
import { coresBarOf, memoryBarOf } from './resource-bars';
import { ResourceBar } from './ResourceBar';
import { gigabytes, type ResourceSize } from './resource-form';
import { forgetPorts, leaveQuestion } from './stop-run';

/** Hidden this long, the page keeps no port and no name of a program outside sessions, as Rust keeps none. */
const FORGET_AFTER_MS = 10_000;

/**
 * The last samples that carried figures. Hiding the page ends every offer Rust made, so
 * `offersStand` is false from then until the next sample; `namesGone` is so from ten seconds hidden.
 */
function useLastSamples({ load: { sample }, visible, nowMs }: Pick<Monitor, 'load' | 'visible' | 'nowMs'>) {
  const [samples, setSamples] = useState(NO_SAMPLES);
  const held = sample === null ? samples : heldSamples(samples, sample, nowMs);
  if (held !== samples) setSamples(held);
  const latest = held.latest?.sample ?? null;
  const [hiddenAfter, setHiddenAfter] = useState<LoadRead | null>(null);
  if (!visible && hiddenAfter !== latest) setHiddenAfter(latest);
  const [forgotten, setForgotten] = useState<LoadRead | null>(null);
  const namesGone = latest !== null && forgotten === latest;
  useTimeout(() => {
    setForgotten(latest);
    forgetPorts();
  }, visible || namesGone ? null : { after: FORGET_AFTER_MS });
  return { latest, withCores: held.withCores?.sample ?? null, namesGone, offersStand: visible && hiddenAfter !== latest };
}

/** Why the computer is short of cores or of memory, beside the bar it concerns. */
function useCause({ judgement: { verdict, cause, queueTimes } }: Monitor['load'], latest: LoadRead | null) {
  const t = useTranslations('workStatus.computer.cause');
  if (cause === null || (verdict !== 'busy' && verdict !== 'over')) return null;
  const values = { times: (queueTimes ?? 0).toFixed(1), used: (latest?.mac?.cpuCores ?? 0).toFixed(1), total: latest?.mac?.coreCount ?? 0 };
  return {
    of: cause === 'pressureHigh' || cause === 'pressureCritical' ? ('memory' as const) : ('cpu' as const),
    words: <span data-testid="monitor-cause" className={verdict === 'over' ? 'text-[color:var(--workshop-act-text)]' : 'text-[color:var(--color-text-secondary)]'}>{t(cause, values)}</span>,
  };
}

/** What holds this computer's cores, memory and ports now, and a stop for a server a session started. */
export function ResourcesTab({ monitor }: { monitor: Monitor }) {
  const t = useTranslations('workStatus');
  const { load, root, selected, focusPort, nowMs, go } = monitor;
  const small = useViewportBelow(1200);
  const wide = !useViewportBelow(1801);
  const size: ResourceSize = small ? 's' : wide ? 'w' : 'm';
  const { latest, withCores, namesGone, offersStand } = useLastSamples(monitor);
  const cause = useCause(load, latest);
  useEffect(() => leaveQuestion, []);

  const pageClass = cn('min-h-0 flex-1 overflow-y-auto pb-[var(--page-bottom-breath)] pr-5 pt-3.5', wide ? 'pl-18' : 'pl-10');
  if (load.status === 'off') {
    return (
      <div data-testid="monitor-resources" className={pageClass}>
        <EmptyState className="border-0 bg-transparent p-0" title={t('load.off')} titleAs="h2" description={t('reads.load.caption')}
          action={<Button size="sm" data-testid="monitor-load-turn-on" onClick={() => writeLoadRead(true)}>{t('reads.turnOn')}</Button>} />
      </div>
    );
  }
  if (!latest?.mac) {
    return (
      <div data-testid="monitor-resources" className={cn(pageClass, 'text-body leading-body text-[color:var(--color-text-tertiary)]')}>
        {t(load.status === 'pending' ? 'computer.verdict.first' : 'tower.failed')}
      </div>
    );
  }

  const failed = load.status === 'failed';
  const dim = failed || namesGone;
  const { coreCount, memoryTotalBytes } = latest.mac;
  const sessions = monitor.sessions.filter(session => session.endedAtMs === null);
  const cores = withCores && coresBarOf(withCores, sessions);
  const memory = memoryBarOf(latest, sessions);
  const totalGb = Math.round(gigabytes(memoryTotalBytes));
  const reading = t('computer.verdict.first');
  return (
    <div data-testid="monitor-resources" className={pageClass}>
      <ResourceBar id="cpu" heading={t('resources.cpu', { total: coreCount })} bar={cores} size={size} strongEvery={6} selected={selected} dim={dim} reading={reading}
        free={cores ? Math.max(0, coreCount - Number(cores.used.toFixed(1))).toFixed(1) : ''}
        note={failed ? <span className="min-w-0 truncate text-[color:var(--color-text-secondary)]">{t('tower.failed')}</span> : cause?.of === 'cpu' ? cause.words : null} />
      <div className="h-2.5" />
      <ResourceBar id="memory" heading={t('resources.memory', { total: totalGb })} bar={memory} size={size} strongEvery={8} unit={t('resources.gb')} selected={selected} dim={dim} reading={reading}
        free={memory ? String(totalGb - Math.round(memory.used)) : ''}
        note={cause?.of === 'memory' ? cause.words : null} />
      <div className={cn('flex gap-6', small ? 'mt-2' : 'mt-3.5')}>
        <PortList root={root} lines={namesGone || !latest.ports ? null : portLinesOf(latest.ports, sessions)} notRead={namesGone ? reading : t('bar.unread', { what: t('bar.ports') })} size={size} selected={selected} focusPort={focusPort} offersStand={offersStand} dim={dim} nowMs={nowMs} />
        <ProgramList sample={latest} sessions={sessions} size={size} selected={selected} namesGone={namesGone} dim={dim} onSelect={key => go.select(key === selected?.key ? null : key)} />
      </div>
    </div>
  );
}

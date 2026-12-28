import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { writeLoadRead } from '@/shared/lib/preferences/work-status-preferences';
import { useViewportBelow } from '@/shared/lib/use-viewport-below';
import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { Button, EmptyState } from '@/shared/ui';

import type { Monitor } from '../../model/monitor-view';
import { withoutNames } from '../../model/use-worktree-load';
import { heldSamples, NO_SAMPLES, STALE_AFTER_MS } from '../bar/computer-vitals';
import { PLACE_CARD_CLASS } from '../work/work-classes';
import { DiskBlock } from './DiskBlock';
import { portLinesOf } from './port-lines';
import { PortList } from './PortList';
import { ProgramList } from './ProgramList';
import { coresBarOf, memoryBarOf } from './resource-bars';
import { ResourceBar } from './ResourceBar';
import { gigabytes, RESOURCE_FORM, type ResourceSize } from './resource-form';
import { leaveQuestion } from './stop-run';

/**
 * The last samples that carried figures. Hiding the page ends every offer Rust made, so
 * `offersStand` is false from then until the next sample, and for one too old to speak of now. What is held here past a failed sample loses its
 * ports and names with the rest.
 */
function useLastSamples({ load: { sample, namesGone }, visible, nowMs }: Pick<Monitor, 'load' | 'visible' | 'nowMs'>) {
  const [samples, setSamples] = useState(NO_SAMPLES);
  let held = sample === null ? samples : heldSamples(samples, sample, nowMs);
  if (namesGone && held.latest?.sample.ports) held = { ...held, latest: { ...held.latest, sample: withoutNames(held.latest.sample) } };
  if (held !== samples) setSamples(held);
  const latest = held.latest?.sample ?? null;
  const [hiddenAfter, setHiddenAfter] = useState<LoadRead | null>(null);
  if (!visible && hiddenAfter !== latest) setHiddenAfter(latest);
  const isStale = held.latest !== null && nowMs - held.latest.atMs > STALE_AFTER_MS;
  return { latest, withCores: held.withCores?.sample ?? null, isStale, offersStand: visible && !isStale && hiddenAfter !== latest };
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

/** What holds this computer's cores, memory, disk and ports now, a clear of build output, and a stop for a server a session started. */
export function ResourcesTab({ monitor, listWidth }: { monitor: Monitor; /** What the list of work takes of the window. */ listWidth: number }) {
  const t = useTranslations('workStatus');
  const { load, root, selected, nowMs, go } = monitor;
  const { namesGone } = load;
  const small = useViewportBelow(1200 + listWidth);
  const wide = !useViewportBelow(1801 + listWidth);
  const isStacked = useViewportBelow(1040 + listWidth);
  const size: ResourceSize = small ? 's' : wide ? 'w' : 'm';
  const { latest, withCores, isStale, offersStand } = useLastSamples(monitor);
  const cause = useCause(load, latest);
  useEffect(() => leaveQuestion, []);

  const pageClass = 'min-h-0 flex-1 overflow-y-auto px-5 pb-2 pt-5';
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

  const failed = load.status === 'failed' || isStale;
  const dim = failed || namesGone;
  const { coreCount, memoryTotalBytes } = latest.mac;
  const sessions = monitor.sessions.filter(session => session.endedAtMs === null);
  const cores = withCores && coresBarOf(withCores, sessions);
  const memory = memoryBarOf(latest, sessions);
  const totalGb = Math.round(gigabytes(memoryTotalBytes));
  const reading = t('computer.verdict.first');
  const over = load.judgement.verdict !== 'over' ? null : load.judgement.cause === 'pressureCritical' || load.judgement.cause === 'pressureHigh' ? 'memory' : 'cpu';
  const programs = <ProgramList key="programs" sample={latest} sessions={sessions} size={size} isStacked={isStacked} selected={selected} areCoresPending={!withCores && !failed} namesGone={namesGone} dim={dim} onSelect={key => go.select(key === selected?.key ? null : key)} />;
  const diskAndPorts = (
    <div key="ports" className={cn('flex flex-none flex-col', small ? 'gap-3.5' : 'gap-4')} style={{ width: isStacked ? '100%' : RESOURCE_FORM[size].ports }}>
      <div className={cn(PLACE_CARD_CLASS, 'flex-none px-4 pb-3 empty:hidden')}><DiskBlock monitor={monitor} /></div>
      <PortList root={root} lines={namesGone || !latest.ports ? null : portLinesOf(latest.ports, sessions)} begunAfterMs={load.begunAfterMs} notRead={namesGone ? reading : t('bar.unread', { what: t('bar.ports') })} size={isStacked ? 'm' : size} selected={selected} offersStand={offersStand} dim={dim} nowMs={nowMs} />
    </div>
  );
  return (
    <div data-testid="monitor-resources" className={pageClass}>
      <div className={cn(!wide && 'mx-auto max-w-[73.75rem]')}>
      <ResourceBar id="cpu" name={t('resources.cpu', { total: coreCount })} used={cores && cores.used.toFixed(1)} total={coreCount} isOver={over === 'cpu'} bar={cores} size={size} strongEvery={6} selected={selected} dim={dim} reading={reading}
        free={cores ? Math.max(0, coreCount - Number(cores.used.toFixed(1))).toFixed(1) : ''}
        note={failed ? <span className="min-w-0 truncate text-[color:var(--color-text-secondary)]">{t('tower.failed')}</span> : cause?.of === 'cpu' ? cause.words : null} />
      <div className="h-2.5" />
      <ResourceBar id="memory" name={t('resources.memory', { total: totalGb })} used={memory && String(Math.round(memory.used))} total={totalGb} isOver={over === 'memory'} bar={memory} size={size} strongEvery={8} unit={t('resources.gb')} selected={selected} dim={dim} reading={reading}
        free={memory ? String(totalGb - Math.round(memory.used)) : ''}
        note={cause?.of === 'memory' ? cause.words : null} />
      {/* Keyed, so what stands first changes with the width and neither starts over. */}
      <div className={cn('mt-3 flex', isStacked ? 'flex-col gap-3.5' : 'items-start gap-4')}>{isStacked ? [programs, diskAndPorts] : [diskAndPorts, programs]}</div>
      </div>
    </div>
  );
}

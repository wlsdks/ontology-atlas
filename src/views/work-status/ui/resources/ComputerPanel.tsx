import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChartNoAxesColumn } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { writeLoadRead } from '@/shared/lib/preferences/work-status-preferences';
import { computerPanel, useIsComputerPanelOpen } from '@/shared/lib/work-status/computer-panel';
import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { Button } from '@/shared/ui';
import { Surface } from '@/shared/ui/surfaces/surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';

import type { Monitor } from '../../model/monitor-view';
import { withoutNames } from '../../model/use-worktree-load';
import type { SessionListLine } from '../../model/session-list-line';
import { heldSamples, NO_SAMPLES, STALE_AFTER_MS } from '../bar/held-samples';
import { CleanupSeat } from '../CleanupSeat';
import { WorkStatusReads } from '../WorkStatusReads';
import { DiskBlock, DiskMeter } from './DiskBlock';
import { useDiskRun } from './disk-run';
import { HeldParts, Meter } from './Meter';
import { portLinesOf } from './port-lines';
import { PortList } from './PortList';
import { ProgramList } from './ProgramList';
import { coresBarOf, memoryBarOf } from './resource-bars';
import { SMALL_BUTTON_CLASS } from './small-button';
import { leaveQuestion } from './stop-run';
import { gigabytes } from './units';
import { usedFigure } from './used-figure';

/** A press on the bar toggles by itself, and what opened from inside the panel is a part of it. */
const PART_OF_IT = '[data-place="computer"], [data-transient-surface], [role="dialog"], [role="listbox"]';

/** What this computer does now, over whatever screen is open: it rises from the bar at the foot of the window and is as high as what it says. */
export function ComputerPanel({ monitor, readsLine, onTimeline, onChooseFolder, onExited }: { monitor: Monitor; /** What is said of the reads of sessions; none where no repository is read. */ readsLine?: SessionListLine; onTimeline: () => void; /** Given where no folder may be read yet, and this computer is read by a folder's grant. */ onChooseFolder?: () => void; onExited?: () => void }) {
  const t = useTranslations('workStatus');
  const connect = useTranslations('codeFolder');
  const isOpen = useIsComputerPanelOpen();
  const panel = useRef<HTMLElement>(null);
  const close = () => {
    computerPanel.close();
    // The keyboard goes back to the press that opened it, unless it is already elsewhere.
    if (panel.current?.contains(document.activeElement)) document.querySelector<HTMLElement>('[data-place="computer"]')?.focus({ preventScroll: true });
  };
  useEscapeLayer({ open: isOpen, onEscape: close, within: [panel] });
  useEffect(() => {
    if (!isOpen) return undefined;
    const onPress = ({ target }: PointerEvent) => {
      if (target instanceof Element && !target.closest(PART_OF_IT)) computerPanel.close();
    };
    document.addEventListener('pointerdown', onPress, true);
    return () => document.removeEventListener('pointerdown', onPress, true);
  }, [isOpen]);
  useEffect(() => {
    if (isOpen) panel.current?.focus({ preventScroll: true });
  }, [isOpen]);
  const isRead = monitor.platform === 'macos';
  return (
    <>
      {/* Its shadow ends at the bar, so the press that opened it stays as easy to read as before. */}
      <Surface
        ref={panel}
        open={isOpen}
        onExited={onExited}
        as="section"
        origin="calc(100% - 9rem) 100%"
        // eslint-disable-next-line no-restricted-syntax -- a non-modal panel over the page; Dialog's scrim and focus trap would block the screen it reports beside
        role="dialog"
        aria-label={t('startWork.computer')}
        tabIndex={-1}
        data-testid="monitor-resources"
        data-over-sheet=""
        {...transientSurface('anchored')}
        className="topology-ui-scale fixed bottom-[calc(var(--app-status-bar-height,0px)+8px)] right-2 z-[var(--z-dialog)] flex max-h-[calc(100dvh-var(--app-status-bar-height,0px)-64px)] w-[min(57.5rem,calc(100vw-1rem))] flex-col rounded-panel border border-[color:var(--color-divider)] bg-[color:var(--color-panel)] text-[color:var(--color-text-primary)] shadow-[var(--shadow-elevation-3)] outline-hidden [clip-path:inset(-104px_-8px_-8px_-104px)]"
      >
        <header className="flex h-12 flex-none items-center gap-3 pl-5 pr-3">
          <h2 className="text-body-lg leading-body-lg font-[var(--font-weight-emphasis)]">{t('startWork.computer')}</h2>
          <span className="flex-1" />
          {isRead && !onChooseFolder ? (
            <Button size="sm" variant="ghost" data-testid="monitor-timeline" className={SMALL_BUTTON_CLASS} onClick={() => {
              computerPanel.close();
              onTimeline();
            }}>
              <span className="flex items-center gap-1.5"><ChartNoAxesColumn aria-hidden size={13} />{t('resources.chart')}</span>
            </Button>
          ) : null}
          {readsLine ? <WorkStatusReads line={readsLine} choices={monitor.switches} /> : null}
        </header>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-5 pb-5">
          {isRead && onChooseFolder ? (
            <div className="flex items-center justify-between gap-6 text-body leading-body">
              <p className="text-[color:var(--color-text-secondary)]">{t('resources.needsFolder')}</p>
              <Button size="sm" className="flex-none" onClick={onChooseFolder}>{connect('pickerTitle')}</Button>
            </div>
          ) : isRead ? <ThisComputer monitor={monitor} isOpen={isOpen} /> : <p data-testid="monitor-platform" className="max-w-prose text-body leading-body text-[color:var(--color-text-secondary)]">{t(`platform.${monitor.platform as 'windows' | 'linux'}`)}</p>}
        </div>
      </Surface>
      {isOpen ? <CleanupSeat /> : null}
    </>
  );
}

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

/** Why the computer is short of cores or of memory, under the meter it concerns. */
function useCause({ judgement: { verdict, cause, queueTimes } }: Monitor['load'], latest: LoadRead | null) {
  const t = useTranslations('workStatus.computer.cause');
  if (cause === null || (verdict !== 'busy' && verdict !== 'over')) return null;
  const values = { times: (queueTimes ?? 0).toFixed(1), used: (latest?.mac?.cpuCores ?? 0).toFixed(1), total: latest?.mac?.coreCount ?? 0 };
  return {
    of: cause === 'pressureHigh' || cause === 'pressureCritical' ? ('memory' as const) : ('cpu' as const),
    words: <span data-testid="monitor-cause" className={verdict === 'over' ? 'text-[color:var(--workshop-act-text)]' : 'text-[color:var(--color-text-secondary)]'}>{t(cause, values)}</span>,
  };
}

/** The height of what was read last, before that of a computer with a few sessions. */
let heightWhenRead = 480;
const keepHeight = (read: HTMLElement | null) => {
  if (read) heightWhenRead = read.offsetHeight;
};

/** What holds this computer's cores, memory, disk and ports now, a clear of build output, and a stop for a server a session started. */
function ThisComputer({ monitor, isOpen }: { monitor: Monitor; isOpen: boolean }) {
  const t = useTranslations('workStatus');
  const { load, root, selected, nowMs, go } = monitor;
  const { namesGone } = load;
  const { latest, withCores, isStale, offersStand } = useLastSamples(monitor);
  const cause = useCause(load, latest);
  // While it leaves it asks no more, so one opened again before it was gone reads the disk anew.
  const disk = useDiskRun(root, monitor.visible && isOpen);
  useEffect(() => leaveQuestion, []);

  if (load.status === 'off') {
    return (
      <div className="flex items-center justify-between gap-6 text-body leading-body">
        <p className="text-[color:var(--color-text-secondary)]">{t('load.off')}</p>
        <Button size="sm" data-testid="monitor-load-turn-on" className="flex-none" onClick={() => writeLoadRead(true)}>{t('reads.turnOn')}</Button>
      </div>
    );
  }
  // As high as it was last, so it does not grow under the eye as the first reading comes.
  if (!latest?.mac) return <p className="text-body leading-body text-[color:var(--color-text-tertiary)]" style={load.status === 'pending' ? { minHeight: heightWhenRead } : undefined}>{t(load.status === 'pending' ? 'computer.verdict.first' : 'tower.failed')}</p>;

  const failed = load.status === 'failed' || isStale;
  const dim = failed || namesGone;
  const { coreCount, memoryTotalBytes } = latest.mac;
  const sessions = monitor.sessions.filter(session => session.endedAtMs === null);
  const cores = withCores && coresBarOf(withCores, sessions);
  const memory = memoryBarOf(latest, sessions);
  const totalGb = Math.round(gigabytes(memoryTotalBytes));
  const reading = t('computer.verdict.first');
  const over = load.judgement.verdict !== 'over' ? null : load.judgement.cause === 'pressureCritical' || load.judgement.cause === 'pressureHigh' ? 'memory' : 'cpu';
  const figureOf = (used: string, total: number, unit: string): ReactNode => t.rich('resources.usedOf', { used, total, unit, figure: usedFigure });
  const leftOf = (left: string, unit: string) => t('resources.left', { left: `${left} ${unit}` });
  return (
    <div ref={keepHeight}>
      <div className="grid auto-cols-fr grid-flow-col gap-x-8">
        <Meter id="cpu" name={t('resources.cpu')} isOver={over === 'cpu'} dim={dim} bar={<HeldParts bar={cores} selected={selected} />}
          figure={cores ? figureOf(cores.used.toFixed(1), coreCount, t('resources.cores')) : reading}
          note={failed ? t('tower.failed') : cause?.of === 'cpu' ? cause.words : cores ? leftOf(Math.max(0, coreCount - Number(cores.used.toFixed(1))).toFixed(1), t('resources.cores')) : null} />
        <Meter id="memory" name={t('resources.memory')} isOver={over === 'memory'} dim={dim} bar={<HeldParts bar={memory} selected={selected} />}
          figure={memory ? figureOf(String(Math.round(memory.used)), totalGb, t('resources.gb')) : reading}
          note={cause?.of === 'memory' ? cause.words : memory ? leftOf(String(totalGb - Math.round(memory.used)), t('resources.gb')) : null} />
        <DiskMeter run={disk} />
      </div>
      <div className="mt-4 border-t border-[color:var(--color-divider)] pt-3 empty:hidden"><DiskBlock monitor={monitor} run={disk} /></div>
      <div className={cn('mt-3 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-8 border-t border-[color:var(--color-divider)] pt-3')}>
        <ProgramList sample={latest} sessions={sessions} selected={selected} areCoresPending={!withCores && !failed} namesGone={namesGone} dim={dim} onSelect={key => go.select(key === selected?.key ? null : key)} />
        <PortList root={root} lines={namesGone || !latest.ports ? null : portLinesOf(latest.ports, sessions)} begunAfterMs={load.begunAfterMs} notRead={namesGone ? reading : t('bar.unread', { what: t('resources.ports') })} selected={selected} offersStand={offersStand} dim={dim} nowMs={nowMs} />
      </div>
    </div>
  );
}

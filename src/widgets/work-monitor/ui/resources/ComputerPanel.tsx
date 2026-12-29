import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { writeLoadRead } from '@/shared/lib/preferences/work-status-preferences';
import { computerPanel, useIsComputerPanelOpen } from '@/shared/lib/work-status/computer-panel';
import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { Button } from '@/shared/ui';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { Surface } from '@/shared/ui/surfaces/surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';

import type { Monitor } from '../../model/monitor-view';
import type { SessionListLine } from '../../model/session-list-line';
import { useShownReading } from '../bar/use-shown-reading';
import { CleanupSeat } from '../CleanupSeat';
import { WorkStatusReads } from '../WorkStatusReads';
import { factsOf, type Facts } from './computer-use';
import { DiskBlock, DiskMeter } from './DiskBlock';
import { useDiskRun } from './disk-run';
import { HeldParts, Meter } from './Meter';
import { portLinesOf } from './port-lines';
import { PortList } from './PortList';
import { ProgramList } from './ProgramList';
import { SMALL_BUTTON_CLASS } from './small-button';
import { leaveQuestion } from './stop-run';
import { gigabytes } from './units';
import { useToldFacts } from './use-told-facts';
import { usedFigure } from './used-figure';

/** A press on the bar toggles by itself, and what opened from inside the panel is a part of it. */
const PART_OF_IT = '[data-place="computer"], [data-transient-surface], [role="dialog"], [role="listbox"]';

/** What this computer does now, over whatever screen is open: it rises from the bar at the foot of the window and is as high as what it says. */
export function ComputerPanel({ monitor, readsLine, onChooseFolder, onExited }: { monitor: Monitor; /** What is said of the reads of sessions; none where no repository is read. */ readsLine?: SessionListLine; /** Given where no folder may be read yet, and this computer is read by a folder's grant. */ onChooseFolder?: () => void; onExited?: () => void }) {
  const t = useTranslations('workStatus');
  const connect = useTranslations('codeFolder');
  const navigate = useNavigate({ from: '/$locale' });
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
        className="topology-ui-scale fixed bottom-[calc(var(--app-status-bar-height,0px)+8px)] right-2 z-[var(--z-dialog)] flex max-h-[calc(100dvh-var(--app-status-bar-height,0px)-64px)] w-[min(37.5rem,calc(100vw-1rem))] flex-col rounded-panel border border-[color:var(--color-divider)] bg-[color:var(--color-panel)] text-[color:var(--color-text-primary)] shadow-[var(--shadow-elevation-3)] outline-hidden [clip-path:inset(-104px_-8px_-8px_-104px)]"
      >
        <header className="flex h-12 flex-none items-center gap-3 pl-5 pr-3">
          <h2 className="text-body-lg leading-body-lg font-[var(--font-weight-emphasis)]">{t('startWork.computer')}</h2>
          <span className="flex-1" />
          {isRead && !onChooseFolder ? (
            <Button size="sm" variant="ghost" data-testid="monitor-see-all" className={SMALL_BUTTON_CLASS} onClick={() => {
              computerPanel.close();
              void navigate({ to: '/$locale/this-computer/' });
            }}>
              {t('resources.seeAll')}
            </Button>
          ) : null}
          {readsLine ? <WorkStatusReads line={readsLine} choices={monitor.switches} opens="over-panel" /> : null}
        </header>
          {isRead && onChooseFolder ? (
            <div className="flex px-5 pb-5 items-center justify-between gap-6 text-body leading-body">
              <p className="text-[color:var(--color-text-secondary)]">{t('resources.needsFolder')}</p>
              <Button size="sm" className="flex-none" onClick={onChooseFolder}>{connect('pickerTitle')}</Button>
            </div>
          ) : isRead ? <ThisComputer monitor={monitor} isOpen={isOpen} /> : <p data-testid="monitor-platform" className="max-w-prose px-5 pb-5 text-body leading-body text-[color:var(--color-text-secondary)]">{t(`platform.${monitor.platform as 'windows' | 'linux'}`)}</p>}
      </Surface>
      {isOpen ? <CleanupSeat /> : null}
    </>
  );
}

/** Why the computer is short of cores or of memory. */
function useCause({ judgement: { verdict, cause, queueTimes } }: Monitor['load'], latest: LoadRead | null): ReactNode {
  const t = useTranslations('workStatus.computer.cause');
  if (cause === null || (verdict !== 'busy' && verdict !== 'over')) return null;
  const values = { times: (queueTimes ?? 0).toFixed(1), used: (latest?.mac?.cpuCores ?? 0).toFixed(1), total: latest?.mac?.coreCount ?? 0 };
  return <span data-testid="monitor-cause" className={verdict === 'over' ? 'text-[color:var(--workshop-act-text)]' : undefined}>{t(cause, values)}</span>;
}

/** Who uses this computer, or which ports are open. */
type Tab = 'who' | 'ports';

/** What holds this computer's cores, memory, disk and ports now, a clear of build output, and a stop for a server a session started. */
function ThisComputer({ monitor, isOpen }: { monitor: Monitor; isOpen: boolean }) {
  const t = useTranslations('workStatus');
  const { load, root, selected, nowMs, go } = monitor;
  const [tab, setTab] = useState<Tab>('who');
  const { shown, latest, withCores, isStale, offersStand, leftReadAtMs } = useShownReading(monitor);
  const told = useToldFacts();
  const facts = useMemo(() => shown && factsOf(shown.sample, shown.sessions), [shown]);
  const withRates = useMemo(() => (shown && withCores ? factsOf(withCores, shown.sessions) : null), [shown, withCores]);
  const cause = useCause(load, latest);
  // While it leaves it asks no more, so one opened again before it was gone reads the disk anew.
  const disk = useDiskRun(root, monitor.visible && isOpen);
  useEffect(() => leaveQuestion, []);

  if (load.status === 'off') {
    return (
      <div className="flex items-center justify-between gap-6 px-5 pb-5 text-body leading-body">
        <p className="text-[color:var(--color-text-secondary)]">{t('load.off')}</p>
        <Button size="sm" data-testid="monitor-load-turn-on" className="flex-none" onClick={() => writeLoadRead(true)}>{t('reads.turnOn')}</Button>
      </div>
    );
  }
  const failed = load.status === 'failed' || (isStale && leftReadAtMs === null);
  const dim = shown !== null && (failed || load.namesGone || leftReadAtMs !== null);
  const reading = t('computer.verdict.first');
  const over = load.judgement.verdict !== 'over' ? null : load.judgement.cause === 'pressureCritical' || load.judgement.cause === 'pressureHigh' ? 'memory' : 'cpu';
  const lineOf = (id: 'cpu' | 'memory', of: Facts | null) => {
    const measure = id === 'cpu' ? 'cores' : 'gb';
    const used = of && (id === 'cpu' ? of.mac.cpuCores : gigabytes(of.mac.memoryUsedBytes));
    const total = of && Math.round(id === 'cpu' ? of.mac.coreCount : gigabytes(of.mac.memoryTotalBytes));
    const isRead = of !== null && used !== null && total !== null;
    return (
      <Meter id={id} name={t(`resources.${id}`)} isOver={over === id} dim={dim}
        figure={isRead ? t.rich('resources.usedOf', { used: used.toFixed(1), total, unit: t(`resources.${measure}`), figure: usedFigure }) : reading}
        bar={isRead ? <HeldParts facts={of} measure={measure} selected={selected} /> : null}
        left={isRead ? t('resources.left', { left: Math.max(0, total - Number(used.toFixed(1))).toFixed(1) }) : null} />
    );
  };
  const choose = (next: Tab) => {
    leaveQuestion();
    setTab(next);
  };
  const lines = !shown?.sample.ports || load.namesGone ? null : portLinesOf(shown.sample.ports, shown.sessions);
  const portCount = lines && new Set(lines.flatMap(({ ports }) => ports)).size;
  const notRead = load.namesGone || (shown === null && !failed) ? reading : t('bar.unread', { what: t('resources.ports') });
  const said = failed ? t('tower.failed') : cause;
  return (
    <>
      <div className="flex-none px-5 pb-3">
        {lineOf('cpu', facts?.isWhole ? facts : (withRates ?? told))}
        {lineOf('memory', facts ?? told)}
        <DiskMeter run={disk} />
        {said ? <p className="truncate pl-39 text-label leading-label text-[color:var(--color-text-secondary)]">{said}</p> : null}
        <div className="pl-39 pt-1 empty:hidden"><DiskBlock monitor={monitor} run={disk} place="panel" /></div>
      </div>
      <div className="flex min-h-0 flex-col border-t border-[color:var(--color-divider)] pt-3">
        <div className="flex-none px-5 pb-1">
          <SegmentedControl ariaLabel={t('startWork.computer')} testId="monitor-computer-tab" value={tab} onChange={choose}
            options={[{ value: 'who', label: t('resources.who') }, { value: 'ports', label: portCount === null ? t('resources.ports') : <>{t('resources.ports')} <span className="ml-1 tabular-nums text-[color:var(--color-text-tertiary)]">{portCount}</span></> }]} />
        </div>
        {/* One height for both, so that neither the tabs nor the bars move under the hand. */}
        <div data-testid="monitor-computer-body" className="scrollbar-subtle relative h-98 min-h-0 overflow-y-auto overscroll-contain px-5 pb-4 pt-1 [@media(max-height:799px)]:h-75">
          {tab === 'ports' ? (
            <PortList root={root} lines={lines} begunAfterMs={load.begunAfterMs} notRead={notRead} selected={selected} offersStand={offersStand && leftReadAtMs === null} dim={dim} nowMs={nowMs} />
          ) : facts ? (
            <div className={cn(dim && 'opacity-55')}><ProgramList facts={facts} selected={selected} onSelect={key => go.select(key === selected?.key ? null : key)} /></div>
          ) : failed ? null : <p role="status" className="flex h-7.5 items-center text-body leading-body text-[color:var(--color-text-secondary)]">{t('resources.reading')}</p>}
        </div>
      </div>
    </>
  );
}

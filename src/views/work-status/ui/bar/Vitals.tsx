import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';

import type { Monitor } from '../../model/monitor-view';
import { diskFiguresOf, isLow } from '../resources/disk-row';
import { diskNow, useDiskRun } from '../resources/disk-run';
import { sessionColour } from './session-colour';
import { heldSamples, NO_SAMPLES, vitalsOf, type Figure, type PortsVital, type Vital } from './computer-vitals';

const PRESS_CLASS = 'rounded-chip outline-hidden transition-colors hover:bg-[color:var(--color-overlay-1)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
const FIGURE_CLASS = 'mx-1 align-middle text-display leading-display tracking-display font-[var(--font-weight-emphasis)]';
const PORT_CLASS = cn(PRESS_CLASS, '-mx-1 px-1 font-mono leading-body text-[color:var(--color-text-primary)]');

/** A bar a core or 4 GB per cell, filled by session and then by what no session holds. */
function Meter({ figure: { cells, parts, staleSinceMs }, className }: { figure: Figure; className: string }) {
  return (
    <span aria-hidden data-testid="monitor-meter" className={cn('hidden h-4 overflow-hidden rounded-micro min-[1400px]:block', staleSinceMs !== null && 'opacity-55', className)}>
      <svg width="100%" height="100%" className="block">
        <rect width="100%" height="100%" className="fill-[color:var(--color-border-strong)]" />
        {parts.map(({ key, from, width, hue }) => (
          <rect key={key} x={`${from}%`} width={`${width}%`} height="100%" fill={hue === undefined ? 'var(--work-unheld)' : sessionColour(hue)} />
        ))}
        {Array.from({ length: cells - 1 }, (_, seam) => (
          <rect key={seam} x={`${((seam + 1) / cells) * 100}%`} width="1" height="100%" className="fill-[color:var(--color-canvas)]" />
        ))}
      </svg>
    </span>
  );
}

function CpuOrMemory({ id, vital, meterClass, drawsMeter }: { id: 'cpu' | 'memory'; vital: Vital; meterClass: string; drawsMeter: boolean }) {
  const t = useTranslations('workStatus');
  const what = t(`timeline.${id}`);
  if (vital.kind !== 'figure') return <span data-vital={id} data-vital-state={vital.kind}>{vital.kind === 'reading' ? what : t(`bar.${vital.kind}`, { what })}</span>;
  const ink = vital.over ? 'text-[color:var(--workshop-act-text)]' : vital.staleSinceMs === null ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]';
  return (
    <span data-vital={id} data-vital-state={vital.staleSinceMs === null ? 'read' : 'old'} className="flex items-center gap-2.5">
      <span>
        {t.rich(`bar.${id}`, {
          used: vital.used,
          total: vital.total,
          figure: chunks => (
            <>
              <span className={cn(FIGURE_CLASS, ink)}>{chunks}</span>
              {vital.over ? <span className={cn('mr-1 font-[var(--font-weight-emphasis)]', ink)}>{t('computer.verdict.over')}</span> : null}
            </>
          ),
          unit: chunks => <span className="max-[1399.98px]:hidden">{chunks}</span>,
        })}
      </span>
      {drawsMeter ? <Meter figure={vital} className={meterClass} /> : null}
    </span>
  );
}

function Ports({ vital, onOpen }: { vital: PortsVital; onOpen: (port?: number) => void }) {
  const t = useTranslations('workStatus.bar');
  const what = t('ports');
  const frame = (children: ReactNode) => <span data-vital="ports" data-vital-state={vital.kind} className="flex items-baseline gap-1.5 min-[1200px]:gap-2.5">{children}</span>;
  if (vital.kind === 'count') {
    return frame(
      <button type="button" title={t('open')} aria-label={t('portCount', { count: vital.count })} onClick={() => onOpen()} className={cn(PRESS_CLASS, '-mx-1 px-1')}>
        {what}
        <span className={cn(FIGURE_CLASS, 'mr-0 ml-2 text-[color:var(--color-text-primary)]')}>{vital.count}</span>
      </button>,
    );
  }
  if (vital.kind !== 'ports') return frame(vital.kind === 'reading' ? what : t(vital.kind, { what }));
  const [first, second] = vital.held;
  const more = (shown: number, className: string) =>
    vital.held.length > shown ? (
      <button type="button" title={t('open')} onClick={() => onOpen()} className={cn(PRESS_CLASS, '-mx-1 px-1', className)}>{t('more', { count: vital.held.length - shown })}</button>
    ) : null;
  return frame(
    <>
      {what}
      <button type="button" title={t('open')} onClick={() => onOpen(first)} className={PORT_CLASS}>:{first}</button>
      {second === undefined ? null : <button type="button" title={t('open')} onClick={() => onOpen(second)} className={cn(PORT_CLASS, 'max-[1399.98px]:hidden')}>:{second}</button>}
      {more(1, 'min-[1400px]:hidden')}
      {more(2, 'max-[1399.98px]:hidden')}
    </>,
  );
}

/** What is left on a disk that runs short, in place of the ports. */
function DiskShort({ freeGb, onOpen }: { freeGb: number; onOpen: () => void }) {
  const t = useTranslations('workStatus');
  return (
    <button type="button" data-vital="disk" title={t('bar.open')} onClick={onOpen} className={cn(PRESS_CLASS, '-mx-1.5 flex h-8 items-center px-1.5 text-[color:var(--color-status-warning)]')}>
      <span>{t.rich('disk.low', { free: freeGb, figure: chunks => <span className={FIGURE_CLASS}>{chunks}</span> })}</span>
    </button>
  );
}

/**
 * This computer at the toolbar's right end, the same place on every tab: cores, memory and the ports
 * sessions hold, or a disk that runs short. Bars, units and a second port stand from 1400 px, where the English tabs leave room.
 */
export function Vitals({ monitor }: { monitor: Monitor }) {
  const t = useTranslations('workStatus');
  const { load: { sample }, nowMs, go, address, root, visible } = monitor;
  const [samples, setSamples] = useState(NO_SAMPLES);
  const held = heldSamples(samples, sample, nowMs);
  if (held !== samples) setSamples(held);
  const { cpu, memory, ports } = vitalsOf(monitor, held);
  // Resources draws the same bars large, so its toolbar keeps the figures alone.
  const drawsMeter = address.tab !== 'resources';
  // The Disk block asks while Resources is open, and reads what could be cleared too.
  const disk = diskNow(useDiskRun(root, visible && drawsMeter, false));
  const oldSinceMs = memory.kind === 'figure' ? memory.staleSinceMs : null;
  const age = oldSinceMs === null ? null : stepAgeOf(oldSinceMs, nowMs, 'noSign').text;
  return (
    <div data-testid="monitor-vitals" className="flex items-center gap-3.5 whitespace-nowrap text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)] min-[1200px]:gap-6.5">
      <button type="button" title={t('bar.open')} data-testid="monitor-open-resources" onClick={() => go.openTab('resources')} className={cn(PRESS_CLASS, '-mx-1.5 flex h-8 items-center gap-3.5 px-1.5 min-[1200px]:gap-6.5')}>
        <CpuOrMemory id="cpu" vital={cpu} drawsMeter={drawsMeter} meterClass="w-31.5 min-[1800.02px]:w-54" />
        <CpuOrMemory id="memory" vital={memory} drawsMeter={drawsMeter} meterClass="w-28 min-[1800.02px]:w-48" />
      </button>
      {disk && isLow(disk) ? <DiskShort freeGb={diskFiguresOf(disk).freeGb} onOpen={() => go.openTab('resources')} /> : age ? <span data-testid="monitor-vitals-age">{t('age.ago', { age: t(age.key, age.values) })}</span> : <Ports vital={ports} onOpen={port => go.openTab('resources', { port })} />}
    </div>
  );
}

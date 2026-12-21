import { memo, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { formatSize } from '@/shared/lib/format-size';
import { clockX } from '@/shared/lib/work-status/signals/clock-lanes';
import type { ComputerRow, WorktreeTable } from '@/shared/lib/work-status/signals/computer-table';
import type { ComputerJudgement } from '@/shared/lib/work-status/signals/computer-verdict';
import { recordedMsOf, smoothedCpu, type CpuHistory } from '@/shared/lib/work-status/signals/cpu-history';
import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { controlClass } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { computerFiguresOf } from '../model/computer-figures';
import { COMPUTER_TABLE_CLASS } from './table-columns';
import { WorktreeList } from './WorktreeList';

/** How load was read for the panel: off and unsupported draw no figure. */
export type ComputerLoadStatus = 'off' | 'pending' | 'read' | 'failed' | 'unsupported';

const LINE = 24;
/** Program rows in view before the rest scroll, so the list above keeps its room. */
const ROWS_SHOWN = 5;
const PAD = 16;
/** The first table row sits one line and a breath under the panel's title. */
const FIRST_ROW = PAD + 8 + LINE;
const TEXT_LEFT = 'calc(16px + var(--work-run-figure-w) + var(--work-run-figure-gutter) + var(--work-run-time-col) + 16px)';
const FIGURE_CLASS = 'truncate text-right tabular-nums text-[color:var(--color-text-tertiary)]';
/** A total is wider than its column and reaches left, toward the title. */
const TOTAL_CLASS = 'flex justify-end tabular-nums text-[color:var(--color-text-tertiary)]';
const USED_CLASS = 'text-[color:var(--color-text-primary)]';
const OVER_CLASS = 'text-[color:var(--workshop-act-text)]';
const decimal = (value: number) => value.toFixed(1);

export interface ComputerPanelProps {
  status: ComputerLoadStatus;
  sample: LoadRead | null;
  judgement: ComputerJudgement;
  cpu: CpuHistory;
  rows: readonly ComputerRow[];
  nowMs: number;
  /** The shared clock's width, so the CPU history shares the list's x. */
  figureWidth: number;
  worktrees: WorktreeTable;
  worktreesOpen: boolean;
  onToggleWorktrees: () => void;
  /** Each agent's name, by key, for a row's holder and a worktree's agent. */
  agentNames: ReadonlyMap<string, string>;
  /** Clean up merged, at the head of the opened worktree list, or while it runs hidden. */
  cleanup: ReactNode;
}

/**
 * This computer's CPU on the clock: from where Running's record starts to now, smoothed over three
 * samples, with how long it has recorded once a sample exists. A gap stays a gap.
 */
function CpuFigure({ cpu, nowMs, width, coreCount, height }: { cpu: CpuHistory; nowMs: number; width: number; coreCount: number | null; height: number }) {
  const t = useTranslations('workStatus.computer');
  const age = useTranslations('workStatus.age');
  const recorded = recordedMsOf(cpu, nowMs);
  if (width <= 0 || recorded === null || cpu.startedAtMs === null) return null;
  const samples = smoothedCpu(cpu, nowMs);
  const top = PAD + LINE;
  const y = (cores: number) => height - height * Math.min(1, cores / (coreCount || 1));
  const runs: Array<Array<{ x: number; y: number }>> = [[]];
  for (const sample of samples) {
    if (sample.cores === null) {
      if (runs.at(-1)!.length > 0) runs.push([]);
      continue;
    }
    runs.at(-1)!.push({ x: clockX(sample.atMs, nowMs, width), y: y(sample.cores) });
  }
  const last = runs.at(-1)!;
  if (last.length > 0) last.push({ x: width, y: last.at(-1)!.y });
  const firstX = clockX(cpu.startedAtMs, nowMs, width);
  const drawn = coreCount !== null && height > 0 ? runs.filter(run => run.length > 1) : [];
  return (
    <>
      {drawn.length > 0 ? (
        <svg aria-hidden width={width} height={height + 1} className="pointer-events-none absolute left-4" style={{ top }}>
          {drawn.map(run => (
            <path key={run[0]!.x} d={`M${run[0]!.x},${height} ${run.map(point => `L${point.x},${point.y}`).join(' ')} L${run.at(-1)!.x},${height} Z`} className="fill-[var(--work-run-silhouette)]" />
          ))}
        </svg>
      ) : null}
      <span className="absolute whitespace-nowrap text-body leading-body text-[color:var(--color-text-tertiary)]" style={{ top: PAD, left: 16 + Math.min(firstX, Math.max(0, width - 96)) }}>
        {t('recorded', { age: age('minutes', { minutes: Math.max(1, Math.floor(recorded / 60_000)) }) })}
      </span>
    </>
  );
}

/** One row of the table: program, who started it, cores, memory, and why it has no Stop. */
function ProgramRow({ row, names }: { row: ComputerRow; names: ReadonlyMap<string, string> }) {
  const t = useTranslations('workStatus');
  const locale = useLocale();
  const holder = row.holder.kind === 'agent'
    ? (names.get(row.holder.agentKey) ?? row.holder.name ?? row.holder.branch ?? '')
    : t(`computer.holder.${row.holder.kind}`);
  return (
    <div data-testid="running-computer-row" className={cn(COMPUTER_TABLE_CLASS, 'h-6 items-center')}>
      <span className="truncate text-[color:var(--color-text-secondary)]">{t(`load.tool.${row.program}`)}</span>
      <span className={cn('truncate', row.holder.kind === 'agent' ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]')}>{holder}</span>
      <span className={cn(FIGURE_CLASS, 'max-[1199.98px]:invisible')}>{row.cores === null ? '' : t('computer.rowCores', { cores: decimal(row.cores) })}</span>
      <span className={FIGURE_CLASS}>{formatSize(row.memoryBytes, locale)}</span>
      <span className="truncate text-right text-label leading-label tracking-label text-[color:var(--color-text-tertiary)]">{row.keep ? t(`computer.keep.${row.keep}`) : ''}</span>
    </div>
  );
}

/**
 * This computer, a panel under the list, always: cores and memory used of the total, red only when
 * overloaded, with the cause; the CPU history on the list's clock, starting where Running's record
 * starts; one row per program group and who holds it, heaviest first; and a last line that opens
 * every worktree Git lists, in place.
 */
export const ComputerPanel = memo(function ComputerPanel(props: ComputerPanelProps) {
  const { status, sample, judgement, cpu, rows, nowMs, figureWidth, worktrees, worktreesOpen, onToggleWorktrees, agentNames, cleanup } = props;
  const t = useTranslations('workStatus');
  const figures = status === 'read' && sample ? computerFiguresOf(sample) : null;
  const over = judgement.verdict === 'over';
  const coreCount = figures?.coreCount ?? cpu.coreCount;
  /** The history spans from under the title to just past the last row's words, three lines at least. */
  const figureHeight = Math.max(3 * LINE, Math.min(rows.length, ROWS_SHOWN) * LINE);
  const word = status === 'pending' || (status === 'read' && judgement.verdict === 'first')
    ? t('computer.verdict.first')
    : status === 'failed'
      ? t('tower.failed')
      : status === 'off'
        ? t('load.off')
        : null;
  const cause = over && judgement.cause
    ? judgement.cause === 'queue'
      ? t('computer.cause.queue', { times: decimal(judgement.queueTimes ?? 0) })
      : judgement.cause === 'cores'
        ? t('computer.cause.cores', { used: decimal(figures?.coresUsed ?? 0), total: figures?.coreCount ?? 0 })
        : t(`computer.cause.${judgement.cause}`)
    : null;
  return (
    <section
      data-testid="running-computer"
      data-status={status}
      data-verdict={judgement.verdict}
      aria-label={t('computer.title')}
      className="relative max-h-[38vh] min-h-0 overflow-y-auto rounded-panel bg-[color:var(--color-panel)] pb-4 shadow-[inset_0_0_0_1px_var(--color-border-soft)]"
    >
      {status === 'read' || status === 'failed' ? (
        <CpuFigure cpu={cpu} nowMs={nowMs} width={figureWidth} coreCount={coreCount} height={figureHeight} />
      ) : null}
      <div className="relative pr-5" style={{ paddingLeft: TEXT_LEFT, paddingTop: PAD }}>
        <div className={cn(COMPUTER_TABLE_CLASS, 'h-5 items-center')}>
          <p className="flex min-w-0 items-baseline gap-3">
            <span className="flex-none font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('computer.title')}</span>
            {cause ? <span data-testid="running-computer-cause" className={cn('truncate', OVER_CLASS)}>{cause}</span> : null}
            {word ? <span className="truncate text-[color:var(--color-text-tertiary)]">{word}</span> : null}
          </p>
          <span />
          <span className={cn(TOTAL_CLASS, 'max-[1199.98px]:invisible')}>
            {figures?.coresUsed != null ? (
              <span className="whitespace-nowrap">{t.rich('computer.cores', {
                used: decimal(figures.coresUsed),
                total: figures.coreCount,
                figure: chunks => <span className={over && (judgement.cause === 'queue' || judgement.cause === 'cores') ? OVER_CLASS : USED_CLASS}>{chunks}</span>,
              })}</span>
            ) : null}
          </span>
          <span className={TOTAL_CLASS}>
            {figures ? (
              <span className="whitespace-nowrap">{t.rich('computer.memory', {
                used: Math.round(figures.memoryUsedGb),
                total: Math.round(figures.memoryTotalGb),
                figure: chunks => <span className={figures.pressure === 'critical' ? OVER_CLASS : USED_CLASS}>{chunks}</span>,
              })}</span>
            ) : null}
          </span>
          <span />
        </div>
        <div className="overflow-y-auto overscroll-contain" style={{ marginTop: FIRST_ROW - PAD - 20, maxHeight: ROWS_SHOWN * LINE }}>
          {rows.map(row => <ProgramRow key={row.key} row={row} names={agentNames} />)}
        </div>
        <div className={cn(COMPUTER_TABLE_CLASS, 'h-6 items-center')}>
          <div className="col-span-4 flex min-w-0 items-center gap-3">
            <button
              type="button"
              data-testid="running-worktrees-toggle"
              aria-expanded={worktreesOpen}
              onClick={onToggleWorktrees}
              className={controlClass({ shape: 'link', tone: 'strong', className: '-ml-4 flex-none text-body' })}
            >
              <ChevronRight size={ICON_SIZE.sm} aria-hidden className={cn('motion-safe:transition-transform motion-safe:duration-[var(--motion-base)]', worktreesOpen && 'rotate-90')} />
              <span className="font-[var(--font-weight-emphasis)]">{t('computer.worktrees', { count: worktrees.count })}</span>
            </button>
            <span className="truncate text-[color:var(--color-text-tertiary)]">{t('computer.worktreesSummary', { free: worktrees.free, merged: worktrees.merged })}</span>
          </div>
          <span className="flex justify-end">{cleanup}</span>
        </div>
      </div>
      {worktreesOpen ? <WorktreeList table={worktrees} nowMs={nowMs} agentNames={agentNames} /> : null}
    </section>
  );
});

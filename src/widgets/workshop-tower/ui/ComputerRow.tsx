import { memo } from 'react';
import { useTranslations } from 'use-intl';
import { BUSY_TIMES, OVER_TIMES, type ComputerJudgement } from '@/shared/lib/work-status/signals/computer-verdict';
import { COMPUTER_ROW, loadHour } from '@/shared/lib/work-status/signals/load-history';
import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { cn } from '@/shared/lib/cn';
import { CountPips, HourTrace, LevelBar, type LevelPart } from '@/shared/ui/measure';
import { computerFiguresOf } from '../model/computer-figures';
import { ComputerVerdict } from './ComputerVerdict';

/** The name column and the now column, as the tower lines them up: narrow, then from 1400 px. */
const ROW_CLASS =
  'grid flex-none grid-cols-[276px_minmax(0,1fr)_166px] gap-x-6 border-b border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] py-4 min-[1400px]:grid-cols-[340px_minmax(0,1fr)_252px] px-10';
const NAME_LINE_CLASS = 'flex flex-wrap items-center gap-x-3 text-body-lg leading-body-lg';
const NAME_CLASS = 'text-[color:var(--color-text-secondary)]';
const CAUSE_CLASS = 'mt-1 text-body leading-body text-[color:var(--color-text-secondary)]';
const FIT_CLASS = 'mt-1 flex flex-wrap items-center gap-x-3 text-body leading-body text-[color:var(--color-text-tertiary)]';
const NOW_CLASS = 'grid grid-cols-2 gap-x-3.5 min-[1400px]:gap-x-5';
const HEAD_CLASS = 'block text-right text-label leading-label text-[color:var(--color-text-tertiary)]';
const FIGURE_CLASS = 'mt-1 mb-1.5 block text-right text-body leading-label tabular-nums text-[color:var(--color-text-secondary)]';
const CAPACITY_CLASS = 'text-[color:var(--color-text-tertiary)]';
const WORD_CLASS = 'mt-1 block text-right text-label leading-label';
const WATCH_INK = 'text-[color:var(--color-status-warning)]';
const ACT_INK = 'text-[color:var(--workshop-act-text)]';

/** What the row is drawn from; each changes only when a sample arrives, so the row renders once a sample. */
export interface ComputerRowProps {
  /** `pending` before the first answer; the page draws no row while load is off or unsupported. */
  status: 'pending' | 'read' | 'failed';
  sample: LoadRead | null;
  judgement: ComputerJudgement;
  /** Worktrees whose session is working now: the cards the CPU count sits under. */
  working: number;
}

const decimal = (value: number) => value.toFixed(1);

/** One now column: its head, the figure over its capacity, the level, and the word under it. */
function NowFigure({ head, used, capacity, parts, cells, usedInk, word, wordInk, testId }: {
  head: string;
  used: string;
  capacity: number;
  parts: readonly LevelPart[];
  cells: boolean;
  usedInk?: string;
  word: string | null;
  wordInk?: string;
  testId: string;
}) {
  return (
    <div className="min-w-0" data-testid={testId}>
      <span className={HEAD_CLASS}>{head}</span>
      <span className={FIGURE_CLASS}>
        <span className={usedInk}>{used}</span>
        <span className={CAPACITY_CLASS}>{` / ${Math.round(capacity)}`}</span>
      </span>
      <LevelBar parts={parts} capacity={capacity} cells={cells} />
      {word ? <span className={cn(WORD_CLASS, wordInk)}>{word}</span> : null}
    </div>
  );
}

/**
 * Row 0 of Workshop: this computer's verdict and its cause, how many of the working worktrees use
 * CPU and, once one has, about how many fit at once, and cores and memory in use against their
 * capacity. It renders only when a sample arrives.
 */
export const ComputerRow = memo(function ComputerRow({ status, sample, judgement, working }: ComputerRowProps) {
  const t = useTranslations('workStatus');
  const figures = status === 'read' && sample ? computerFiguresOf(sample) : null;
  const times = judgement.queueTimes;
  const queueInk = times !== null && times >= OVER_TIMES ? ACT_INK : WATCH_INK;
  const pressureWord = figures?.pressure === 'critical' ? t('computer.pressure.critical') : figures?.pressure === 'warning' ? t('computer.pressure.high') : null;
  const overFit = judgement.fit !== null && judgement.atWork > judgement.fit;
  // The hour already holds this sample: the page records it before the row is told.
  const hour = loadHour(COMPUTER_ROW, 'cores');
  const coreCount = figures?.coreCount ?? hour?.capacity ?? null;
  return (
    <section data-testid="workshop-computer-row" data-status={status} aria-label={t('computer.name')} className={ROW_CLASS}>
      <div className="min-w-0">
        <p className={NAME_LINE_CLASS}>
          <span className={NAME_CLASS}>{t('computer.name')}</span>
          <ComputerVerdict verdict={judgement.verdict} />
        </p>
        {judgement.cause ? (
          <p data-testid="workshop-computer-cause" className={CAUSE_CLASS}>
            {judgement.cause === 'queue'
              ? t('computer.cause.queue', { times: decimal(times ?? 0) })
              : judgement.cause === 'cores'
                ? t('computer.cause.cores', { used: decimal(figures?.coresUsed ?? 0), total: figures?.coreCount ?? 0 })
                : t(`computer.cause.${judgement.cause}`)}
          </p>
        ) : null}
        {status === 'read' && judgement.hold !== null ? (
          <p data-testid="workshop-computer-fit" className={FIT_CLASS}>
            <span>{t('computer.fit.label')}</span>
            <CountPips count={judgement.atWork} limit={Math.max(working, judgement.atWork)} />
            <span className={cn('tabular-nums', overFit ? WATCH_INK : 'text-[color:var(--color-text-secondary)]')}>
              {t('computer.fit.count', { running: judgement.atWork, working })}
            </span>
            {/* A bare text item in the flex line: the row keeps its node budget. */}
            {judgement.fit !== null ? t('computer.fit.room', { fits: judgement.fit }) : null}
          </p>
        ) : null}
      </div>
      <div className="min-w-0">
        <HourTrace
          samples={hour}
          capacity={coreCount}
          labels={{ capacity: t('computer.capacity', { cores: coreCount ?? 0 }), gap: t('computer.gap'), gapShort: t('computer.gapShort') }}
        />
      </div>
      {figures ? (
        <div className={NOW_CLASS}>
          <NowFigure
            testId="workshop-computer-cores"
            head={t('axis.cores')}
            used={figures.coresUsed === null ? '–' : decimal(figures.coresUsed)}
            capacity={figures.coreCount}
            parts={figures.coreParts}
            cells
            word={times !== null && times >= BUSY_TIMES ? t('computer.queue', { times: decimal(times) }) : null}
            wordInk={queueInk}
          />
          <NowFigure
            testId="workshop-computer-memory"
            head={t('axis.memory')}
            used={decimal(figures.memoryUsedGb)}
            capacity={figures.memoryTotalGb}
            parts={figures.memoryParts}
            cells={false}
            usedInk={figures.pressure === 'critical' ? ACT_INK : undefined}
            word={pressureWord}
            wordInk={figures.pressure === 'critical' ? ACT_INK : WATCH_INK}
          />
        </div>
      ) : <div />}
    </section>
  );
});

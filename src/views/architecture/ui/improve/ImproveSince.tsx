import { useFormatter, useLocale, useTranslations } from 'use-intl';

import type {
  HarnessImproveKeptRow,
  HarnessImproveState,
  HarnessImproveVerdict,
  HarnessImproveWriteError,
} from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { CountPips, StateDot, type StateTone } from '@/shared/ui/measure';

import { formatBytes, formatFigure, WATCH_SESSIONS, weekIndexOf } from '../../lib/improve-format';
import { ImproveInfo } from './ImprovePopover';
import { kindTitle, shortDate, writeErrorText, type ImproveT } from './improve-text';

const TABLE_TITLE = 'text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';
const HEAD_CELL = 'px-3 py-2 text-left text-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-tertiary)]';
const CELL = 'px-3 py-2 align-top text-body tabular-nums text-[color:var(--color-text-secondary)]';
/** The anchor column: the starting point every later week is read against. */
const ANCHOR_CELL = 'bg-[color:var(--color-overlay-1)] text-[color:var(--color-text-primary)]';

/** Only Worse asks for attention; every other verdict is a finished, quiet answer. */
const VERDICT_TONE: Readonly<Record<HarnessImproveVerdict, StateTone>> = {
  helped: 'fine',
  same: 'fine',
  worse: 'watch',
  noSpread: 'fine',
  notEnough: 'fine',
};

/** What Undo from the kept table answered, read in the table's row. */
export interface KeptUndoResult {
  keepId: string;
  error: HarnessImproveWriteError | null;
}

function WeeklyTable({ state, t }: { state: HarnessImproveState; t: ImproveT }) {
  const locale = useLocale();
  const format = useFormatter();
  const rows = state.weekly.rows;
  if (rows.length === 0) return null;
  const weeks = rows[0]?.weeks ?? [];
  const dash = '—';
  return (
    <section className="flex flex-col gap-2" aria-labelledby="harness-improve-weekly-title" data-testid="harness-improve-weekly">
      <h3 id="harness-improve-weekly-title" className={TABLE_TITLE}>{t('since.weeklyTitle')}</h3>
      <div className="overflow-x-auto" tabIndex={0} role="group" aria-labelledby="harness-improve-weekly-title">
        <table className="w-max min-w-full border-collapse">
          <thead>
            <tr className="border-b border-[color:var(--color-divider)]">
              <th scope="col" className={cn(HEAD_CELL, 'pl-0')}><span className="sr-only">{t('since.colFigure')}</span></th>
              <th scope="col" className={cn(HEAD_CELL, ANCHOR_CELL)} data-testid="harness-improve-starting-point-head">
                {t('since.startingPoint')}
              </th>
              {weeks.map((week) => (
                <th key={week.weekAtMs} scope="col" className={cn(HEAD_CELL, 'whitespace-nowrap')}>
                  {t('since.week', { date: shortDate(format, week.weekAtMs) })}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.kind} data-kind={row.kind} className="border-b border-[color:var(--color-divider)]">
                <th scope="row" className={cn(CELL, 'max-w-[18rem] pl-0 text-left font-normal text-[color:var(--color-text-primary)]')}>
                  {t(`figures.${row.kind}`)}
                </th>
                <td className={cn(CELL, ANCHOR_CELL, 'font-[var(--font-weight-emphasis)]')} data-testid="harness-improve-starting-point">
                  {row.startingPoint === null ? dash : formatFigure(row.kind, row.startingPoint, locale)}
                </td>
                {row.weeks.map((week, index) => {
                  const ticks = row.ticks.filter((tick) => weekIndexOf(row.weeks, tick.atMs) === index);
                  return (
                    <td key={week.weekAtMs} className={cn(CELL, 'whitespace-nowrap')}>
                      <span className="inline-flex items-center gap-1.5">
                        {week.value === null ? dash : formatFigure(row.kind, week.value, locale)}
                        {ticks.map((tick) => {
                          const label = t('since.tick', { title: kindTitle(t, tick.kind), date: shortDate(format, tick.atMs) });
                          return (
                            <span key={tick.atMs} role="img" aria-label={label} title={label} data-testid="harness-improve-tick"
                              className="inline-block h-3 w-0.5 rounded-full bg-[color:var(--color-indigo-accent)]" />
                          );
                        })}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function KeptStatus({ row, t }: { row: HarnessImproveKeptRow; t: ImproveT }) {
  const locale = useLocale();
  if (row.verdict) {
    const { low, high, sessions, kind } = row.verdict;
    return (
      <span className="flex flex-col gap-0.5">
        <StateDot tone={VERDICT_TONE[kind]} className="text-[color:var(--color-text-primary)]">
          <span data-testid="harness-improve-verdict" data-verdict={kind}>{t(`verdict.${kind}`)}</span>
        </StateDot>
        {low !== null && high !== null ? (
          <span className="pl-4 text-label text-[color:var(--color-text-tertiary)]">
            {t('verdict.band', { low: formatFigure(row.kind, low, locale), high: formatFigure(row.kind, high, locale), sessions })}
          </span>
        ) : null}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2" data-testid="harness-improve-watching">
      <CountPips count={row.watching ?? 0} limit={WATCH_SESSIONS} />
      {t('since.watching', { count: row.watching ?? 0 })}
    </span>
  );
}

function KeptTable({
  state,
  busy,
  undoResult,
  onUndo,
  t,
}: {
  state: HarnessImproveState;
  busy: boolean;
  undoResult: KeptUndoResult | null;
  onUndo: (row: HarnessImproveKeptRow) => void;
  t: ImproveT;
}) {
  const locale = useLocale();
  const format = useFormatter();
  const dash = '—';
  return (
    <section className="flex flex-col gap-2" aria-labelledby="harness-improve-kept-title" data-testid="harness-improve-kept">
      <div className="flex items-center gap-1.5">
        <h3 id="harness-improve-kept-title" className={TABLE_TITLE}>{t('since.tableTitle')}</h3>
        <ImproveInfo title={t('info.verdict.title')} testId="harness-improve-info-verdict">
          <p>{t('info.verdict.body')}</p>
          <p>{t('since.honesty')}</p>
        </ImproveInfo>
      </div>
      {state.kept.length === 0 ? (
        <p className="max-w-[var(--measure-prose)] text-body text-[color:var(--color-text-secondary)]" data-testid="harness-improve-kept-empty">
          {t('since.empty')}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] border-collapse">
            <thead>
              <tr className="border-b border-[color:var(--color-divider)]">
                <th scope="col" className={cn(HEAD_CELL, 'pl-0')}>{t('since.colDate')}</th>
                <th scope="col" className={HEAD_CELL}>{t('since.colChange')}</th>
                <th scope="col" className={HEAD_CELL}>{t('since.colFigure')}</th>
                <th scope="col" className={HEAD_CELL}>{t('since.colBefore')}</th>
                <th scope="col" className={HEAD_CELL}>{t('since.colStatus')}</th>
                <th scope="col" className={HEAD_CELL}><span className="sr-only">{t('action.undo')}</span></th>
              </tr>
            </thead>
            <tbody>
              {state.kept.map((row) => {
                const failed = undoResult?.keepId === row.keepId ? undoResult : null;
                return (
                  <tr key={row.keepId} data-testid="harness-improve-kept-row" data-kind={row.kind} className="border-b border-[color:var(--color-divider)]">
                    <td className={cn(CELL, 'whitespace-nowrap pl-0')}>{shortDate(format, row.atMs)}</td>
                    <td className={cn(CELL, 'text-[color:var(--color-text-primary)]')}>
                      <span className="flex flex-col gap-0.5">
                        {kindTitle(t, row.kind)}
                        <span className="font-mono text-label text-[color:var(--color-text-tertiary)]">{row.file}</span>
                        {row.edited ? <span className="text-label text-[color:var(--color-text-tertiary)]" data-testid="harness-improve-edited">{t('since.edited')}</span> : null}
                      </span>
                    </td>
                    <td className={CELL}>{t(`figures.${row.kind}`)}</td>
                    <td className={cn(CELL, 'whitespace-nowrap')} data-testid="harness-improve-before-after">
                      {t('since.beforeAfter', {
                        before: row.before === null ? dash : formatFigure(row.kind, row.before, locale),
                        after: row.after === null || row.verdict === null ? dash : formatFigure(row.kind, row.after, locale),
                      })}
                    </td>
                    <td className={CELL}>
                      <KeptStatus row={row} t={t} />
                      {failed ? (
                        <p role="alert" data-testid="harness-improve-error" className="mt-1 text-body text-[color:var(--color-status-warning)]">
                          {writeErrorText(t, failed.error, row.file)}
                        </p>
                      ) : null}
                    </td>
                    <td className={cn(CELL, 'pr-0 text-right')}>
                      <Button variant="ghost" size="sm" disabled={busy} data-testid="harness-improve-kept-undo" onClick={() => onUndo(row)}>
                        {t('action.undo')}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/**
 * Since you started: the weekly figures with the starting point as their anchor, the kept table with
 * how a verdict is judged behind its (i), and one small figure for the bytes loaded at session start. Measured only: nothing
 * is summed into a score, and a change in bytes shows only when it is negative.
 */
export function ImproveSince({
  state,
  busy,
  undoResult,
  onUndo,
}: {
  state: HarnessImproveState;
  busy: boolean;
  undoResult: KeptUndoResult | null;
  onUndo: (row: HarnessImproveKeptRow) => void;
}) {
  const t = useTranslations('harnessImprove');
  const locale = useLocale();
  const format = useFormatter();
  const firstWeek = state.weekly.rows[0]?.weeks[0]?.weekAtMs ?? state.read.fromAtMs ?? state.status.checkedAtMs;
  const lastCheck = state.status.checkedAtMs;
  return (
    <section aria-labelledby="harness-improve-since-title" data-testid="harness-improve-since" className="flex flex-col gap-6">
      <h2 id="harness-improve-since-title" className="text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
        {firstWeek !== null && lastCheck !== null
          ? t('since.title', { from: shortDate(format, firstWeek), to: shortDate(format, lastCheck) })
          : t('since.weeklyTitle')}
      </h2>
      <WeeklyTable state={state} t={t} />
      <KeptTable state={state} busy={busy} undoResult={undoResult} onUndo={onUndo} t={t} />
      <div className="flex flex-col gap-1.5">
        <p className="text-label tabular-nums text-[color:var(--color-text-secondary)]" data-testid="harness-improve-loaded">
          {t('since.loaded', { bytes: formatBytes(state.loadedBytes, locale) })}
        </p>
        {state.changeBytes !== null && state.changeBytes < 0 && firstWeek !== null ? (
          <p className="text-label tabular-nums text-[color:var(--color-text-secondary)]" data-testid="harness-improve-change">
            {t('since.change', { change: `−${formatBytes(state.changeBytes, locale)}`, from: shortDate(format, firstWeek) })}
          </p>
        ) : null}
        {state.deltaBytes !== null && state.deltaBytes < 0 ? (
          <p className="text-label tabular-nums text-[color:var(--color-text-secondary)]" data-testid="harness-improve-delta">
            {t('since.delta', { delta: `−${formatBytes(state.deltaBytes, locale)}`, count: state.kept.length })}
          </p>
        ) : null}
      </div>
    </section>
  );
}

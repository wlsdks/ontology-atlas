import { useId, useState } from 'react';
import { useFormatter, useLocale, useTranslations } from 'use-intl';

import type {
  HarnessImproveKeptRow,
  HarnessImproveState,
  HarnessImproveVerdict,
  HarnessImproveWeeklyRow,
  HarnessImproveWriteError,
} from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';
import { Button, CloseButton, controlClass, Dialog, DialogBody } from '@/shared/ui';
import { CountPips, StateDot, type StateTone } from '@/shared/ui/measure';

import { formatBytes, formatFigure, WATCH_SESSIONS, weekIndexOf, weeksBetween } from '../../lib/improve-format';
import { ImproveInfo } from './ImprovePopover';
import { kindTitle, shortDate, writeErrorText, type ImproveT, type ImproveFormat } from './improve-text';

const CARD = 'flex flex-col rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] px-4 py-3.5';
const COLUMN_TITLE = 'text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';
const SECTION_TITLE = 'text-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-tertiary)]';
const HEAD_CELL = 'py-1.5 pl-2 text-right align-bottom text-label font-normal text-[color:var(--color-text-tertiary)]';
const CELL = 'py-1.5 pl-2 text-right align-top text-label tabular-nums text-[color:var(--color-text-secondary)]';
/** The anchor column: the starting point every later week is read against. */
const ANCHOR_CELL = 'text-[color:var(--color-text-primary)]';
/** Weeks the column shows beside the starting point; `since.allWeeks` opens the rest. */
const RECENT_WEEKS = 2;
const DASH = '—';

/** Only Worse asks for attention; every other verdict is a finished, quiet answer. */
const VERDICT_TONE: Readonly<Record<HarnessImproveVerdict, StateTone>> = {
  helped: 'fine',
  same: 'fine',
  worse: 'watch',
  noSpread: 'fine',
  notEnough: 'fine',
};

/** What Undo from the kept list answered, read in the list's row. */
export interface KeptUndoResult {
  keepId: string;
  error: HarnessImproveWriteError | null;
}

function Tick({ row, index, t, format }: { row: HarnessImproveWeeklyRow; index: number; t: ImproveT; format: ImproveFormat }) {
  return row.ticks
    .filter((tick) => weekIndexOf(row.weeks, tick.atMs) === index)
    .map((tick) => {
      const label = t('since.tick', { title: kindTitle(t, tick.kind), date: shortDate(format, tick.atMs) });
      return (
        <span key={tick.atMs} role="img" aria-label={label} title={label} data-testid="harness-improve-tick"
          className="mr-1 inline-block h-2.5 w-0.5 rounded-full bg-[color:var(--color-indigo-accent)] align-[-1px]" />
      );
    });
}

/**
 * The weekly figures: one row per kind, the starting point first, then the weeks from `first` on.
 * The column shows the last two weeks; the dialog shows every week.
 */
function WeeklyTable({ state, first, labelledBy, t }: { state: HarnessImproveState; first: number; labelledBy: string; t: ImproveT }) {
  const locale = useLocale();
  const format = useFormatter();
  const rows = state.weekly.rows;
  const weeks = (rows[0]?.weeks ?? []).slice(first);
  return (
    <table className="w-full border-collapse" aria-labelledby={labelledBy}>
      <thead>
        <tr className="border-b border-[color:var(--color-divider)]">
          <th scope="col" className={cn(HEAD_CELL, 'pl-0 text-left')}>{t('since.colFigure')}</th>
          <th scope="col" className={cn(HEAD_CELL, ANCHOR_CELL)} data-testid="harness-improve-starting-point-head">
            {t('since.startingPoint')}
          </th>
          {weeks.map((week) => (
            <th
              key={week.weekAtMs}
              scope="col"
              aria-label={t('since.week', { date: shortDate(format, week.weekAtMs) })}
              className={cn(HEAD_CELL, 'whitespace-nowrap')}
            >
              {shortDate(format, week.weekAtMs)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.kind} data-kind={row.kind} className="border-b border-[color:var(--color-divider)] last:border-b-0">
            <th scope="row" className="py-1.5 pr-2 text-left align-top text-label font-normal text-[color:var(--color-text-secondary)]">
              {t(`figures.${row.kind}`)}
            </th>
            <td className={cn(CELL, ANCHOR_CELL)} data-testid="harness-improve-starting-point">
              {row.startingPoint === null ? DASH : formatFigure(row.kind, row.startingPoint, locale)}
            </td>
            {row.weeks.slice(first).map((week, index) => (
              <td key={week.weekAtMs} className={cn(CELL, 'whitespace-nowrap')}>
                <Tick row={row} index={first + index} t={t} format={format} />
                {week.value === null ? DASH : formatFigure(row.kind, week.value, locale)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Weekly({ state, t }: { state: HarnessImproveState; t: ImproveT }) {
  const th = useTranslations('harness');
  const titleId = useId();
  const dialogTitleId = useId();
  const [open, setOpen] = useState(false);
  const rows = state.weekly.rows;
  if (rows.length === 0) return null;
  const weekCount = rows[0]?.weeks.length ?? 0;
  return (
    <section className="flex flex-col gap-1.5" data-testid="harness-improve-weekly">
      <h3 id={titleId} className={SECTION_TITLE}>{t('since.weeklyTitle')}</h3>
      <WeeklyTable state={state} first={Math.max(0, weekCount - RECENT_WEEKS)} labelledBy={titleId} t={t} />
      {weekCount > RECENT_WEEKS ? (
        <>
          <button
            type="button"
            data-testid="harness-improve-all-weeks"
            onClick={() => setOpen(true)}
            className={controlClass({ shape: 'link', size: 'lg', tone: 'secondary', hoverInk: 'strong', className: 'self-start text-label' })}
          >
            {t('since.allWeeks')}
          </button>
          <Dialog open={open} onClose={() => setOpen(false)} size="lg" labelledBy={dialogTitleId} testId="harness-improve-all-weeks-dialog">
            <div className="flex items-center justify-between gap-3 pb-3">
              <h2 id={dialogTitleId} className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
                {t('since.weeklyTitle')}
              </h2>
              <CloseButton label={th('close')} onClick={() => setOpen(false)} />
            </div>
            <DialogBody>
              <WeeklyTable state={state} first={0} labelledBy={dialogTitleId} t={t} />
            </DialogBody>
          </Dialog>
        </>
      ) : null}
    </section>
  );
}

/** Kept, helped, watching: three counts of the kept list, and nothing else summed. */
function Tallies({ kept, t }: { kept: HarnessImproveKeptRow[]; t: ImproveT }) {
  const tallies = [
    { key: 'kept', value: kept.length, ink: 'text-[color:var(--color-text-primary)]' },
    { key: 'helped', value: kept.filter((row) => row.verdict?.kind === 'helped').length, ink: 'text-[color:var(--color-success-text-a92)]' },
    { key: 'watching', value: kept.filter((row) => row.verdict === null).length, ink: 'text-[color:var(--color-text-secondary)]' },
  ] as const;
  return (
    <dl className="flex gap-6" data-testid="harness-improve-tallies">
      {tallies.map((tally) => (
        <div key={tally.key} className="flex flex-col-reverse" data-tally={tally.key}>
          <dt className="text-label text-[color:var(--color-text-tertiary)]">{t(`since.tally.${tally.key}`)}</dt>
          <dd className={cn('text-hero font-[var(--font-weight-strong)] tabular-nums', tally.ink)}>{tally.value}</dd>
        </div>
      ))}
    </dl>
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
          <span className="pl-4 text-label tabular-nums text-[color:var(--color-text-tertiary)]">
            {t('verdict.band', { low: formatFigure(row.kind, low, locale), high: formatFigure(row.kind, high, locale), sessions })}
          </span>
        ) : null}
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-[color:var(--color-text-secondary)]" data-testid="harness-improve-watching">
      <CountPips count={row.watching ?? 0} limit={WATCH_SESSIONS} />
      {t('since.watching', { count: row.watching ?? 0 })}
    </span>
  );
}

function KeptList({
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
  const titleId = useId();
  return (
    <section className={cn(CARD, 'gap-1')} aria-labelledby={titleId} data-testid="harness-improve-kept">
      <div className="flex items-center gap-1.5">
        <h3 id={titleId} className={SECTION_TITLE}>{t('since.tableTitle')}</h3>
        <ImproveInfo title={t('info.verdict.title')} testId="harness-improve-info-verdict" align="right">
          <p>{t('info.verdict.body')}</p>
          <p>{t('since.honesty')}</p>
        </ImproveInfo>
      </div>
      {state.kept.length === 0 ? (
        <p className="text-body text-[color:var(--color-text-secondary)]" data-testid="harness-improve-kept-empty">{t('since.empty')}</p>
      ) : (
        <ul className="flex flex-col">
          {state.kept.map((row) => {
            const failed = undoResult?.keepId === row.keepId ? undoResult : null;
            const after = row.after === null || row.verdict === null ? null : formatFigure(row.kind, row.after, locale);
            /* A change with no figure yet has nothing to compare; its watching state below says where it stands. */
            const figures = row.before !== null || after !== null;
            return (
              <li key={row.keepId} data-testid="harness-improve-kept-row" data-kind={row.kind}
                className="flex flex-col gap-1 border-b border-[color:var(--color-divider)] py-2.5 last:border-b-0">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 text-body text-[color:var(--color-text-primary)]">{kindTitle(t, row.kind)}</span>
                  {figures ? (
                    <span className="flex-none text-label tabular-nums text-[color:var(--color-text-secondary)]" data-testid="harness-improve-before-after">
                      {t('since.beforeAfter', { before: row.before === null ? DASH : formatFigure(row.kind, row.before, locale), after: after ?? DASH })}
                    </span>
                  ) : null}
                </div>
                <div className="text-label">
                  <KeptStatus row={row} t={t} />
                </div>
                <div className="flex flex-wrap items-center gap-x-2 text-label text-[color:var(--color-text-tertiary)]">
                  <span className="min-w-0 break-all font-mono">{row.file}</span>
                  <span>· {shortDate(format, row.atMs)}</span>
                  {row.edited ? <span data-testid="harness-improve-edited">· {t('since.edited')}</span> : null}
                  <Button variant="ghost" size="sm" disabled={busy} className="ml-auto" data-testid="harness-improve-kept-undo" onClick={() => onUndo(row)}>
                    {t('action.undo')}
                  </Button>
                </div>
                {failed ? (
                  <p role="alert" data-testid="harness-improve-error" className="text-body text-[color:var(--color-status-warning)]">
                    {writeErrorText(t, failed.error, row.file)}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Before the first check: the column's name and what will build up in it. */
export function ImproveSinceBefore() {
  const t = useTranslations('harnessImprove');
  return (
    <section aria-label={t('since.title')} data-testid="harness-improve-since" data-state="before" className={cn(CARD, 'gap-1.5')}>
      <h2 className={COLUMN_TITLE}>{t('since.title')}</h2>
      <p className="text-body text-[color:var(--color-text-secondary)]" data-testid="harness-improve-since-before">{t('since.beforeFirst')}</p>
    </section>
  );
}

/**
 * Since you started, the right column: kept, helped and watching; the weekly figures anchored on
 * the starting point; the kept changes with their verdict or how far watching has come, how a
 * verdict is judged behind its (i); and the bytes loaded at session start. Measured only: nothing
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
  const titleId = useId();
  const firstWeek = state.weekly.rows[0]?.weeks[0]?.weekAtMs ?? state.read.fromAtMs ?? state.status.checkedAtMs;
  const lastCheck = state.status.checkedAtMs;
  return (
    <section aria-labelledby={titleId} data-testid="harness-improve-since" className="flex flex-col gap-3">
      <div className={cn(CARD, 'gap-4')}>
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <h2 id={titleId} className={COLUMN_TITLE}>{t('since.title')}</h2>
          {firstWeek !== null && lastCheck !== null ? (
            <span className="text-label tabular-nums text-[color:var(--color-text-tertiary)]" data-testid="harness-improve-since-from">
              {t('since.from', { date: shortDate(format, firstWeek), weeks: weeksBetween(firstWeek, lastCheck) })}
            </span>
          ) : null}
        </div>
        <Tallies kept={state.kept} t={t} />
        <Weekly state={state} t={t} />
      </div>
      <KeptList state={state} busy={busy} undoResult={undoResult} onUndo={onUndo} t={t} />
      <div className="flex flex-col gap-1 px-1">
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

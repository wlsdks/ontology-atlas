import { useId, useState } from 'react';
import { useFormatter, useLocale, useTranslations } from 'use-intl';

import type {
  HarnessImproveKeptRow,
  HarnessImproveKind,
  HarnessImproveState,
  HarnessImproveVerdict,
  HarnessImproveWeeklyRow,
  HarnessImproveWriteError,
} from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';
import { Button, CloseButton, controlClass, Dialog, DialogBody } from '@/shared/ui';
import { badgeClass } from '@/shared/ui/badge-class';
import { CountPips, StateDot, type StateTone } from '@/shared/ui/measure';

import { formatBytes, formatFigure, startingWeekAt, ticksShown, WATCH_SESSIONS, weekIndexOf } from '../../lib/improve-format';
import { ImproveInfo } from './ImprovePopover';
import { figureText, kindTitle, shortDate, writeErrorText, type ImproveT, type ImproveFormat } from './improve-text';

const CARD = 'flex flex-col rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] px-4 py-3.5';
const COLUMN_TITLE = 'text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';
const HEAD_CELL = 'py-1.5 pl-3 text-right align-bottom font-normal';
const CELL = 'py-2 pl-3 text-right align-top text-body tabular-nums text-[color:var(--color-text-primary)]';
const SUB = 'block text-caption text-[color:var(--color-text-tertiary)]';
/** Weeks the column shows beside the starting point: this week; `since.allWeeks` opens the rest. */
const RECENT_WEEKS = 1;
const DASH = '—';
const TICK = 'mr-1 inline-block h-2.5 w-0.5 rounded-full bg-[color:var(--color-indigo-accent)] align-[-1px]';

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
          className={TICK} />
      );
    });
}

/** A column head: what the column is, and under it which week or how it is counted. */
/** A week's column head; `sessions` says how many sessions its figures average over. */
function Head({ label, sub, sessions, testId }: { label: string; sub?: string; sessions?: string; testId?: string }) {
  return (
    <th scope="col" className={HEAD_CELL} data-testid={testId}>
      <span className="block whitespace-nowrap text-label text-[color:var(--color-text-secondary)]">{label}</span>
      {sub ? <span className={cn(SUB, 'whitespace-nowrap')}>{sub}</span> : null}
      {sessions ? <span data-week-sessions className={cn(SUB, 'whitespace-nowrap')}>{sessions}</span> : null}
    </th>
  );
}

/**
 * The weekly figures: one row per kind in plain words with its unit under it, the week before the
 * first check, then the weeks from `first` on, the last one this week. A row a proposal still
 * waiting stands on carries that proposal's number.
 */
function WeeklyTable({
  state,
  first,
  ranks,
  labelledBy,
  t,
}: {
  state: HarnessImproveState;
  first: number;
  ranks: ReadonlyMap<HarnessImproveKind, number>;
  labelledBy: string;
  t: ImproveT;
}) {
  const locale = useLocale();
  const format = useFormatter();
  const rows = state.weekly.rows;
  const allWeeks = rows[0]?.weeks ?? [];
  const weeks = allWeeks.slice(first);
  const firstWeek = allWeeks[0]?.weekAtMs;
  const last = allWeeks.length - 1;
  const sessionsText = (count: number | null | undefined) =>
    count === null || count === undefined ? undefined : t('since.sessions', { count });
  return (
    <table className="w-full border-collapse" aria-labelledby={labelledBy}>
      <thead>
        <tr className="border-b border-[color:var(--color-divider)]">
          <th scope="col" className={cn(HEAD_CELL, 'pl-0 text-left text-label text-[color:var(--color-text-tertiary)]')}>{t('since.colFigure')}</th>
          <Head
            label={t('since.startingPoint')}
            sub={firstWeek === undefined ? undefined : t('since.week', { date: shortDate(format, startingWeekAt(firstWeek)) })}
            sessions={sessionsText(state.weekly.startingSessions)}
            testId="harness-improve-starting-point-head"
          />
          {weeks.map((week, index) =>
            first + index === last ? (
              <Head
                key={week.weekAtMs}
                label={t('since.thisWeek')}
                sub={t('since.thisWeekFrom', { date: shortDate(format, week.weekAtMs) })}
                sessions={sessionsText(state.weekly.weekSessions[first + index])}
              />
            ) : (
              <Head
                key={week.weekAtMs}
                label={t('since.week', { date: shortDate(format, week.weekAtMs) })}
                sessions={sessionsText(state.weekly.weekSessions[first + index])}
              />
            ),
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const rank = ranks.get(row.kind);
          return (
            <tr key={row.kind} data-kind={row.kind} className="border-b border-[color:var(--color-divider)] last:border-b-0">
              <th scope="row" className="py-2 pr-2 text-left align-top font-normal">
                <span className="flex flex-wrap items-baseline gap-x-1.5">
                  <span className="text-body text-[color:var(--color-text-primary)]">{t(`figures.${row.kind}.name`)}</span>
                  {rank === undefined ? null : (
                    <span
                      data-testid="harness-improve-proposal-tag"
                      className={badgeClass({ className: 'bg-[color:var(--color-overlay-2)] tabular-nums text-[color:var(--color-text-secondary)]' })}
                    >
                      {t('since.proposalTag', { rank })}
                    </span>
                  )}
                </span>
                <span className="block text-label text-[color:var(--color-text-tertiary)]">{t(`figures.${row.kind}.unit`)}</span>
              </th>
              <td className={CELL} data-testid="harness-improve-starting-point">
                {row.startingPoint === null ? DASH : formatFigure(row.kind, row.startingPoint, locale)}
              </td>
              {row.weeks.slice(first).map((week, index) => (
                <td key={week.weekAtMs} className={cn(CELL, 'whitespace-nowrap')}>
                  <Tick row={row} index={first + index} t={t} format={format} />
                  {week.value === null ? DASH : formatFigure(row.kind, week.value, locale)}
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Under the table: the tick's legend once a tick is drawn, and when this week is too early to read. */
function TableNotes({ state, first, t }: { state: HarnessImproveState; first: number; t: ImproveT }) {
  const rows = state.weekly.rows;
  const legend = ticksShown(rows, first);
  const early = state.weekly.thisWeekEarly;
  if (!legend && !early) return null;
  return (
    <div className="flex flex-col gap-1 text-label text-[color:var(--color-text-tertiary)]">
      {legend ? (
        <p data-testid="harness-improve-tick-legend">
          <span aria-hidden className={TICK} />
          {t('since.tickLegend')}
        </p>
      ) : null}
      {early ? <p data-testid="harness-improve-few-sessions" className="text-body text-[color:var(--color-text-secondary)]">{t('since.fewSessions')}</p> : null}
    </div>
  );
}

function Weekly({ state, ranks, t }: { state: HarnessImproveState; ranks: ReadonlyMap<HarnessImproveKind, number>; t: ImproveT }) {
  const th = useTranslations('harness');
  const titleId = useId();
  const dialogTitleId = useId();
  const [open, setOpen] = useState(false);
  const rows = state.weekly.rows;
  if (rows.length === 0) return null;
  const weekCount = rows[0]?.weeks.length ?? 0;
  const first = Math.max(0, weekCount - RECENT_WEEKS);
  return (
    <section className={cn(CARD, 'gap-2')} aria-labelledby={titleId} data-testid="harness-improve-weekly">
      <h3 id={titleId} className="text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]">{t('since.weeklyTitle')}</h3>
      <WeeklyTable state={state} first={first} ranks={ranks} labelledBy={titleId} t={t} />
      <TableNotes state={state} first={first} t={t} />
      {weekCount > RECENT_WEEKS ? (
        <>
          <button
            type="button"
            data-testid="harness-improve-all-weeks"
            onClick={() => setOpen(true)}
            className={controlClass({ shape: 'link', size: 'lg', tone: 'secondary', hoverInk: 'strong', className: 'self-start' })}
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
              <WeeklyTable state={state} first={0} ranks={ranks} labelledBy={dialogTitleId} t={t} />
              <TableNotes state={state} first={0} t={t} />
            </DialogBody>
          </Dialog>
        </>
      ) : null}
    </section>
  );
}

/**
 * Kept, helped, watching: three counts of the kept list, and nothing else summed. Helped takes the
 * success ink only once something helped.
 */
function Tallies({ kept, t }: { kept: HarnessImproveKeptRow[]; t: ImproveT }) {
  const helped = kept.filter((row) => row.verdict?.kind === 'helped').length;
  const tallies = [
    { key: 'kept', value: kept.length, ink: 'text-[color:var(--color-text-primary)]' },
    { key: 'helped', value: helped, ink: helped > 0 ? 'text-[color:var(--color-success-text-a92)]' : 'text-[color:var(--color-text-secondary)]' },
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
            {t('verdict.band', { low: figureText(t, row.kind, low, locale), high: figureText(t, row.kind, high, locale), sessions })}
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

/** Each kept change: what it is, its figure before and after, its verdict or watching, and Undo. */
function KeptRows({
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
  return (
    <ul className="flex flex-col">
      {state.kept.map((row) => {
        const failed = undoResult?.keepId === row.keepId ? undoResult : null;
        const after = row.after === null || row.verdict === null ? null : figureText(t, row.kind, row.after, locale);
        /* A change with no figure yet has nothing to compare; its watching state below says where it stands. */
        const figures = row.before !== null || after !== null;
        return (
          <li key={row.keepId} data-testid="harness-improve-kept-row" data-kind={row.kind}
            className="flex flex-col gap-1 border-b border-[color:var(--color-divider)] py-2.5 last:border-b-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="min-w-0 text-body text-[color:var(--color-text-primary)]">{kindTitle(t, row.kind)}</span>
              {figures ? (
                <span className="text-label tabular-nums text-[color:var(--color-text-secondary)]" data-testid="harness-improve-before-after">
                  {t('since.beforeAfter', { before: row.before === null ? DASH : figureText(t, row.kind, row.before, locale), after: after ?? DASH })}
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
  );
}

/** Before the first check: the column's question and what will answer it. */
export function ImproveSinceBefore() {
  const t = useTranslations('harnessImprove');
  return (
    <section aria-label={t('since.title')} data-testid="harness-improve-since" data-state="before" className={cn(CARD, 'gap-1.5')}>
      <h2 className={COLUMN_TITLE}>{t('since.title')}</h2>
      <p className="text-body text-[color:var(--color-text-secondary)]" data-testid="harness-improve-since-before">{t('since.empty')}</p>
    </section>
  );
}

/**
 * The right column answers whether the changes kept helped. First card: kept, helped and watching,
 * each kept change with its verdict or how far watching has come (how a verdict is judged behind
 * its hint), and at its foot the memory Claude Code reads first in every session, with what the top
 * proposal would add. Second card: the weekly figures, the week before the first check against this
 * week. Measured only: nothing is summed into a score, and a change in bytes shows only when it is
 * negative.
 */
export function ImproveSince({
  state,
  ranks,
  next,
  busy,
  undoResult,
  onUndo,
}: {
  state: HarnessImproveState;
  /** The rank each proposal still waiting shows under. */
  ranks: ReadonlyMap<HarnessImproveKind, number>;
  /** The top proposal still waiting and the bytes keeping it adds, or null with none to keep. */
  next: { rank: number; bytes: number } | null;
  busy: boolean;
  undoResult: KeptUndoResult | null;
  onUndo: (row: HarnessImproveKeptRow) => void;
}) {
  const t = useTranslations('harnessImprove');
  const locale = useLocale();
  const format = useFormatter();
  const titleId = useId();
  const firstWeek = state.weekly.rows[0]?.weeks[0]?.weekAtMs ?? state.read.fromAtMs ?? state.status.checkedAtMs;
  return (
    <div data-testid="harness-improve-since" className="flex flex-col gap-3">
      <section className={cn(CARD, 'gap-3')} aria-labelledby={titleId} data-testid="harness-improve-kept">
        <div className="flex items-center gap-1.5">
          <h2 id={titleId} className={COLUMN_TITLE}>{t('since.title')}</h2>
          <ImproveInfo title={t('info.verdict.title')} testId="harness-improve-info-verdict" align="right">
            <p>{t('info.verdict.body')}</p>
            <p>{t('since.honesty')}</p>
          </ImproveInfo>
        </div>
        {state.kept.length === 0 ? (
          <p className="text-body text-[color:var(--color-text-primary)]" data-testid="harness-improve-kept-empty">{t('since.empty')}</p>
        ) : (
          <>
            <Tallies kept={state.kept} t={t} />
            <KeptRows state={state} busy={busy} undoResult={undoResult} onUndo={onUndo} t={t} />
          </>
        )}
        <div className="flex flex-col gap-1 border-t border-[color:var(--color-divider)] pt-3 text-label tabular-nums text-[color:var(--color-text-secondary)]">
          <p data-testid="harness-improve-loaded">
            {t('since.loaded', { bytes: formatBytes(state.loadedBytes, locale) })}
            {next ? (
              <span data-testid="harness-improve-next-adds">
                {' · '}
                {t('since.nextAdds', { rank: next.rank, bytes: formatBytes(next.bytes, locale) })}
              </span>
            ) : null}
          </p>
          {state.changeBytes !== null && state.changeBytes < 0 && firstWeek !== null ? (
            <p data-testid="harness-improve-change">
              {t('since.change', { change: `−${formatBytes(state.changeBytes, locale)}`, from: shortDate(format, firstWeek) })}
            </p>
          ) : null}
          {state.deltaBytes !== null && state.deltaBytes < 0 ? (
            <p data-testid="harness-improve-delta">
              {t('since.delta', { delta: `−${formatBytes(state.deltaBytes, locale)}`, count: state.kept.length })}
            </p>
          ) : null}
        </div>
      </section>
      <Weekly state={state} ranks={ranks} t={t} />
    </div>
  );
}

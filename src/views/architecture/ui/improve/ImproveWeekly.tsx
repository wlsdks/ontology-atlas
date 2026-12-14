import { useLocale, useFormatter } from 'use-intl';

import type { HarnessImproveKind, HarnessImproveState, HarnessImproveWeeklyRow } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';
import { badgeClass } from '@/shared/ui/badge-class';

import { formatFigure, startingWeekAt, ticksShown, weekIndexOf } from '../../lib/improve-format';
import { kindTitle, shortDate, type ImproveFormat, type ImproveT } from './improve-text';

const HEAD_CELL = 'py-1.5 pl-3 text-right align-bottom font-normal';
const CELL = 'py-2 pl-3 text-right align-top text-body tabular-nums text-[color:var(--color-text-primary)]';
const SUB = 'block text-caption text-[color:var(--color-text-tertiary)]';
const DASH = '—';
const TICK = 'mr-1 inline-block h-2.5 w-0.5 rounded-full bg-[color:var(--color-indigo-accent)] align-[-1px]';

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
  labelledBy?: string;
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

/**
 * The weekly figures behind the board's disclosure: one row per kind, the week before the first
 * check, then every week since, with where a Keep fell and when this week is too early to read.
 */
export function ImproveWeekly({ state, ranks, labelledBy, t }: { state: HarnessImproveState; ranks: ReadonlyMap<HarnessImproveKind, number>; labelledBy?: string; t: ImproveT }) {
  if (state.weekly.rows.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 overflow-x-auto" data-testid="harness-improve-weekly">
      <WeeklyTable state={state} first={0} ranks={ranks} labelledBy={labelledBy} t={t} />
      <TableNotes state={state} first={0} t={t} />
    </div>
  );
}

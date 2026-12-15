import { useState, type ReactNode } from 'react';
import { useFormatter, useNow } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button, CloseButton, Dialog, DialogBody } from '@/shared/ui';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { RangeMark, rangeScaleMax } from '@/shared/ui/measure';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { skippedLanes, type PushRun, type PushTimesRow, type PushTimesState, type PushTimesTable } from '../../model/checks-path/push-times';
import { CopyButton } from './ChecksDetail';
import { branchWords, lastWords, rangeWords, timeWords } from './push-times-words';
import { visibleLine } from './visible-text';

type Say = (key: string, values?: Record<string, string | number>) => string;

const MINUTE_MS = 60_000;
const RECORD_FILE = 'atlas-push-times.tsv';
const RECENT_HEADING_ID = 'checks-recent-pushes-title';
const TONE: Record<'error' | 'warning', string> = {
  error: 'text-[color:var(--color-danger-text)]',
  warning: 'text-[color:var(--color-status-warning)]',
};
const NOTE = 'text-pretty text-body text-[color:var(--color-text-tertiary)]';
const HEADER_CELL = 'px-2.5 pb-1.5 align-bottom text-label font-normal text-[color:var(--color-text-tertiary)]';
/** The list's other rows: a `RowButton` of size md and its 1px rule; a table row's height holds its rule. */
const ROW = 'h-[calc(--spacing(9)+1px)] border-b border-[color:var(--color-border-soft)]';
const NUMBER_CELL = 'px-2.5 text-right text-label tabular-nums whitespace-nowrap';

/** When a push ended, against a clock that ticks once a minute; a future end reads as now. */
function useEndedWords(): (endedMs: number) => string {
  const format = useFormatter();
  const now = useNow({ updateInterval: MINUTE_MS });
  return (endedMs) => format.relativeTime(new Date(Math.min(endedMs, now.getTime())), now);
}

function PathLine({ path, say }: { path: string; say: Say }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-2">
      <span className="min-w-0 truncate font-mono text-label text-[color:var(--color-text-quaternary)]" title={path}>
        {path}
      </span>
      <CopyButton lines={[path]} label={say('loop.copyPath')} say={say} testId="checks-push-copy-path" />
    </div>
  );
}

function RangeCell({ row, max, say }: { row: PushTimesRow; max: number; say: Say }) {
  return (
    <td className="px-2.5">
      <span className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] items-center gap-3">
        <span className={cn('truncate text-right text-label tabular-nums', row.range ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-quaternary)]')}>
          {rangeWords(row.range, say)}
        </span>
        <RangeMark low={row.range?.low ?? null} high={row.range?.high ?? null} before={null} after={row.dotSeconds} max={max} verdict={null} />
      </span>
    </td>
  );
}

function LastCellView({ row, say }: { row: PushTimesRow; say: Say }) {
  const { text, tone } = lastWords(row.last, say);
  return (
    <td data-push-last={row.last.kind} className={cn(NUMBER_CELL, tone ? TONE[tone] : row.last.kind === 'time' ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]')}>
      {text}
    </td>
  );
}

function RecentPushes({ table, path, hook, close, say }: { table: PushTimesTable; path: string | null; hook: string; close: ReactNode; say: Say }) {
  const ended = useEndedWords();
  const line = (push: PushRun) => {
    const skipped = skippedLanes(push);
    return push.lanes.length === 0 ? say('checks.push.recent.noLanes') : skipped.length > 0 ? say('checks.push.recent.skipped', { lanes: skipped.map(visibleLine).join(', ') }) : null;
  };
  return (
    <div data-testid="checks-recent-pushes" className="flex flex-col">
      <div className="flex items-start gap-3 border-b border-[color:var(--color-border-soft)] px-4 pt-3.5 pb-3">
        <h3 id={RECENT_HEADING_ID} className="min-w-0 flex-1 text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          {say('checks.push.recent.title')}
        </h3>
        {close}
      </div>
      {/* A table, so each column takes its widest entry and the times line up across pushes. */}
      <div className="px-2">
        <table className="w-full border-collapse">
          <tbody>
            {table.recent.map((push, index) => (
              <tr key={index} data-recent-push className={cn(ROW, 'last:border-b-0')}>
                <td className="px-2 py-1.5 [overflow-wrap:anywhere] font-mono text-label text-[color:var(--color-text-secondary)]">
                  {push.branches.length > 0 ? push.branches.map(visibleLine).join(', ') : '-'}
                </td>
                <td className="px-2 py-1.5 text-pretty text-label text-[color:var(--color-text-tertiary)]">{line(push)}</td>
                <td className="px-2 py-1.5 text-right text-label whitespace-nowrap text-[color:var(--color-text-tertiary)]">{ended(push.endedMs)}</td>
                <td className={cn(NUMBER_CELL, 'px-2 py-1.5', push.outcome === 'fail' ? TONE.error : 'text-[color:var(--color-text-secondary)]')}>
                  {push.outcome === 'fail' ? say('checks.push.status.failed', { time: timeWords(push.seconds, say) }) : timeWords(push.seconds, say)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-col gap-2 border-t border-[color:var(--color-border-soft)] px-4 pt-3 pb-4">
        <p className={cn(NOTE, 'text-label')}>{say('checks.push.source', { file: RECORD_FILE, hook })}</p>
        {path ? <PathLine path={path} say={say} /> : null}
      </div>
    </div>
  );
}

function TimesTable({ table, path, hook, say }: { table: PushTimesTable; path: string | null; hook: string; say: Say }) {
  const [open, setOpen] = useState(false);
  const ended = useEndedWords();
  const { lastPush, rows } = table;
  const max = rangeScaleMax(table.scaleValues);
  const branches = branchWords(lastPush.branches, say);
  const when = ended(lastPush.endedMs);
  const lastHeader = branches === null ? say('checks.push.columnLastNoBranch', { when }) : say('checks.push.columnLast', { branches, when });
  return (
    <>
      <table className="w-full table-fixed border-collapse" data-testid="checks-push-times-table">
        <colgroup>
          <col className="w-[26%]" />
          <col className="w-[30%]" />
          <col />
        </colgroup>
        <thead>
          <tr className="border-b border-[color:var(--color-border-soft)]">
            <td />
            <th scope="col" className={cn(HEADER_CELL, 'text-right')}>
              <span data-testid="checks-push-last-header" className="[overflow-wrap:anywhere]">{lastHeader}</span>
            </th>
            <th scope="col" className={cn(HEADER_CELL, 'text-left')}>
              {say('checks.push.columnRange')}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) =>
            row.lane === null ? (
              <tr key="" data-push-row="whole" className={cn(ROW, 'relative hover:bg-[color:var(--color-overlay-1)]')}>
                <th scope="row" className="px-2.5 text-left font-normal">
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    data-testid="checks-push-whole"
                    onClick={() => setOpen(true)}
                    className="max-w-full truncate rounded-micro text-body text-[color:var(--color-text-primary)] after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-[color:var(--color-indigo-focus-ring)]"
                  >
                    {say('checks.push.whole')}
                  </button>
                </th>
                <LastCellView row={row} say={say} />
                <RangeCell row={row} max={max} say={say} />
              </tr>
            ) : (
              <tr key={row.lane} data-push-row="lane" className={ROW}>
                <th scope="row" className="truncate px-2.5 text-left font-mono text-label font-normal text-[color:var(--color-text-secondary)]">
                  {visibleLine(row.lane)}
                </th>
                <LastCellView row={row} say={say} />
                <RangeCell row={row} max={max} say={say} />
              </tr>
            ),
          )}
        </tbody>
      </table>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        size="md"
        labelledBy={RECENT_HEADING_ID}
        testId="checks-recent-pushes-dialog"
        className="flex max-h-[calc(100dvh-var(--chrome-inset)*2)] flex-col overflow-hidden p-0"
      >
        <DialogBody>
          <RecentPushes table={table} path={path} hook={hook} close={<CloseButton label={say('close')} onClick={() => setOpen(false)} className="-mt-1 shrink-0" />} say={say} />
        </DialogBody>
      </Dialog>
    </>
  );
}

/**
 * Checks › Push's Push times: the whole push, then each lane the hook ran, from the record the
 * repository's own pre-push writes. With no record, one line and the Ask that drafts the writer;
 * an unreadable one names the file. Absent when there is nothing to say.
 */
export function ChecksPushTimes({
  state,
  hookPath,
  onAskRecord,
  say,
}: {
  state: PushTimesState;
  /** The pre-push Atlas read, as the repository names it; null when none was read. */
  hookPath: string | null;
  /** Drafts the writer's request into the conversation; null hides the action. */
  onAskRecord: (() => void) | null;
  say: Say;
}) {
  if (state.state === 'absent' || (state.state === 'none' && hookPath === null)) return null;
  const hook = visibleLine(hookPath ?? 'pre-push');
  const budget = state.state === 'read' ? state.table.lastPush.budgetSeconds : null;
  return (
    <div data-checks-group="pushTimes" data-push-times={state.state} className="flex flex-col">
      <h4 className="flex h-8 items-center gap-2 px-2.5 pt-1.5 text-label font-[var(--font-weight-signature)] text-[color:var(--color-text-tertiary)]">
        <span className="truncate">{say('checks.push.title')}</span>
        {budget !== null ? (
          <span data-testid="checks-push-budget" className="ml-auto shrink-0 font-normal tabular-nums text-[color:var(--color-text-tertiary)]">
            {say('checks.push.budget', { time: timeWords(budget, say) })}
          </span>
        ) : null}
      </h4>
      {state.state === 'read' ? (
        <TimesTable table={state.table} path={state.path} hook={hook} say={say} />
      ) : state.state === 'none' ? (
        <div className="flex flex-col items-start gap-2.5 px-2.5 pt-1 pb-3">
          <p className={NOTE}>{say('checks.push.none', { hook })}</p>
          {onAskRecord ? (
            <Button variant="outline" size="sm" data-testid="checks-push-ask-record" onClick={onAskRecord} className="text-[color:var(--color-text-primary)]">
              <AtlasIcon name="agents" size={ICON_SIZE.md} />
              {say('checks.push.askRecord')}
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-2 px-2.5 pt-1 pb-3" data-testid="checks-push-unreadable">
          <p className={NOTE}>{say('checks.push.unreadable', { file: RECORD_FILE, hook })}</p>
          {state.path ? <PathLine path={state.path} say={say} /> : null}
        </div>
      )}
    </div>
  );
}

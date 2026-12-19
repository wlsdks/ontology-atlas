import { Clock } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useFormatter, useNow } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button, CloseButton, Dialog, DialogBody } from '@/shared/ui';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { RangeMark, rangeScaleMax } from '@/shared/ui/measure';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { PushRun, PushTimesRow, PushTimesState, PushTimesTable } from '../../model/checks-path/push-times';
import { PUSH_TIMES_TAIL, SUBGRID } from './checks-columns';
import { CopyButton } from './ChecksDetail';
import { aroundSlot, branchLine, branchWords, lastWords, rangeWords, skippedWords, timeWords } from './push-times-words';
import { visibleLine } from '@/shared/lib/agent-request/visible-text';

type Say = (key: string, values?: Record<string, string | number>) => string;

const MINUTE_MS = 60_000;
const RECORD_FILE = 'atlas-push-times.tsv';
const RECENT_HEADING_ID = 'checks-recent-pushes-title';
const INK = {
  value: 'text-[color:var(--color-text-secondary)]',
  quiet: 'text-[color:var(--color-text-tertiary)]',
  error: 'text-[color:var(--color-danger-text)]',
  warning: 'text-[color:var(--color-status-warning)]',
} as const;
const NOTE = 'text-pretty text-body text-[color:var(--color-text-tertiary)]';
/** A row of the stage's grid, so the last-push column starts where the commands do. */
const COLUMNS = cn(SUBGRID, 'items-center px-2.5');
/** The list's other rows: a `RowButton` of size md and its 1px rule. */
const ROW = 'h-[calc(--spacing(9)+1px)] border-b border-[color:var(--color-border-soft)]';
const WHOLE_INK = 'text-body font-[var(--font-weight-emphasis)]';
const CELL = 'min-w-0 truncate';

/** When a push ended, against a clock that ticks once a minute; a future end reads as now. */
function useEndedWords(): (endedMs: number) => string {
  const format = useFormatter();
  const now = useNow({ updateInterval: MINUTE_MS });
  return (endedMs) => format.relativeTime(new Date(Math.min(endedMs, now.getTime())), now);
}

/** The record's path as shown: one line, without characters a reader cannot see; Copy copies it so too. */
function PathLine({ path, say }: { path: string; say: Say }) {
  const shown = visibleLine(path);
  return (
    <div className="flex min-w-0 items-center justify-between gap-2">
      <span className="min-w-0 truncate font-mono text-label text-[color:var(--color-text-tertiary)]" title={shown}>
        {shown}
      </span>
      <CopyButton lines={[path]} label={say('loop.copyPath')} say={say} testId="checks-push-copy-path" />
    </div>
  );
}

/** Whole push's time, with its budget beside it in a quieter ink; over budget, those words warn. */
function WholeLast({ row, budget, say }: { row: PushTimesRow; budget: number | null; say: Say }) {
  const { last } = row;
  if (last.kind === 'failed') return <span className={INK.error}>{say('checks.push.status.failed', { time: timeWords(last.seconds, say) })}</span>;
  if (last.kind !== 'time' && last.kind !== 'overBudget') return null;
  const time = <span className={INK.value}>{timeWords(last.seconds, say)}</span>;
  if (budget === null) return time;
  const key = last.kind === 'overBudget' ? 'checks.push.overBudget' : 'checks.push.withinBudget';
  const [before, after] = aroundSlot(say, key, { budget: timeWords(budget, say) }, 'time');
  const words = cn('text-label font-normal', last.kind === 'overBudget' ? INK.warning : INK.quiet);
  return (
    <>
      {before ? <span className={words}>{before}</span> : null}
      {time}
      {after ? <span className={words}>{after}</span> : null}
    </>
  );
}

function LastCellView({ row, budget, say }: { row: PushTimesRow; budget: number | null; say: Say }) {
  if (row.lane === null) {
    return (
      <span role="cell" data-push-last={row.last.kind} className={cn(CELL, WHOLE_INK, 'tabular-nums')}>
        <WholeLast row={row} budget={budget} say={say} />
      </span>
    );
  }
  const { text, tone } = lastWords(row.last, say);
  return (
    <span role="cell" data-push-last={row.last.kind} className={cn(CELL, 'text-label tabular-nums', INK[tone])} title={text}>
      {text}
    </span>
  );
}

function RangeCell({ row, max, say }: { row: PushTimesRow; max: number; say: Say }) {
  const { text, figure, track } = rangeWords(row, say);
  const words = cn(CELL, 'text-label tabular-nums', figure ? INK.value : INK.quiet);
  if (!track) {
    return (
      <span role="cell" data-push-range="none" className={cn(words, 'col-span-2')}>
        {text}
      </span>
    );
  }
  return (
    <span role="cell" data-push-range={figure ? 'range' : 'one'} className="col-span-2 grid min-w-0 grid-cols-subgrid items-center">
      <span className={words} title={text}>
        {text}
      </span>
      <RangeMark low={row.range?.low ?? null} high={row.range?.high ?? null} before={null} after={row.dotSeconds} max={max} verdict={null} />
    </span>
  );
}

function RowName({ row, say }: { row: PushTimesRow; say: Say }) {
  if (row.lane === null) return <span role="rowheader" className={cn(CELL, WHOLE_INK, INK.value)}>{say('checks.push.whole')}</span>;
  const name = visibleLine(row.lane);
  return (
    <span role="rowheader" className={cn(CELL, 'font-mono text-label', INK.value)} title={name}>
      {name}
    </span>
  );
}

/** The last-push heading, its branch in the branch's own type; the whole line is its tooltip. */
function LastHeading({ push, say }: { push: PushRun; say: Say }) {
  const ended = useEndedWords();
  const when = ended(push.endedMs);
  const branches = branchWords(push.branches, say);
  if (branches === null) return <>{say('checks.push.columnLastNoBranch', { when })}</>;
  const [before, after] = aroundSlot(say, 'checks.push.columnLast', { when }, 'branches');
  const [moreBefore, moreAfter] = branches.more ?? ['', ''];
  return (
    <>
      {before}
      {moreBefore}
      <span className={cn('font-mono', INK.value)}>{branches.first}</span>
      {moreAfter}
      {after}
    </>
  );
}

function lastHeadingLine(push: PushRun, ended: (endedMs: number) => string, say: Say): string {
  const when = ended(push.endedMs);
  const branches = branchLine(push.branches, say);
  return branches === null ? say('checks.push.columnLastNoBranch', { when }) : say('checks.push.columnLast', { branches, when });
}

function recentTime(push: PushRun, say: Say): { text: string; tone: keyof typeof INK } {
  const time = timeWords(push.seconds, say);
  if (push.outcome === 'fail') return { text: say('checks.push.status.failed', { time }), tone: 'error' };
  if (push.budgetSeconds !== null && push.seconds > push.budgetSeconds) {
    return { text: say('checks.push.overBudget', { time, budget: timeWords(push.budgetSeconds, say) }), tone: 'warning' };
  }
  return { text: time, tone: 'value' };
}

function RecentPushes({ table, path, hook, close, say }: { table: PushTimesTable; path: string | null; hook: string; close: ReactNode; say: Say }) {
  const ended = useEndedWords();
  const cell = 'px-2 py-1.5 text-label';
  return (
    <div data-testid="checks-recent-pushes" className="flex flex-col">
      <div className="flex items-start gap-3 border-b border-[color:var(--color-border-soft)] px-4 pt-3.5 pb-3">
        <h3 id={RECENT_HEADING_ID} className="min-w-0 flex-1 text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          {say('checks.push.recent.title')}
        </h3>
        {close}
      </div>
      {/*
        One grid, so the times line up across pushes. The branch takes its own width up to 16rem
        before it wraps; the skip note, last, takes the rest and is the cell that wraps first.
      */}
      <div role="table" aria-labelledby={RECENT_HEADING_ID} className="grid grid-cols-[auto_fit-content(16rem)_auto_minmax(0,1fr)] px-2">
        {table.recent.map((push, index) => {
          const time = recentTime(push, say);
          return (
            <div
              key={index}
              role="row"
              data-recent-push
              className="col-span-4 grid min-h-[calc(--spacing(9)+1px)] grid-cols-subgrid items-center border-b border-[color:var(--color-border-soft)] last:border-b-0"
            >
              <span role="cell" className={cn(cell, 'whitespace-nowrap', INK.quiet)}>{ended(push.endedMs)}</span>
              <span role="cell" className={cn(cell, 'font-mono [overflow-wrap:anywhere]', INK.value)}>{push.branches.length > 0 ? push.branches.map(visibleLine).join(', ') : '-'}</span>
              <span role="cell" data-recent-time={time.tone} className={cn(cell, 'tabular-nums whitespace-nowrap', INK[time.tone])}>
                {time.text}
              </span>
              <span role="cell" className={cn(cell, 'text-pretty', INK.quiet)}>{skippedWords(push, say)}</span>
            </div>
          );
        })}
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
  const rangeTitle = say('checks.push.columnRange');
  const budget = lastPush.outcome === 'pass' ? lastPush.budgetSeconds : null;
  return (
    <>
      <div role="table" aria-label={say('checks.push.title')} data-testid="checks-push-times-table" className={SUBGRID}>
        <div role="row" className={cn(COLUMNS, 'h-8 pt-1.5 text-label', INK.quiet)}>
          <span role="columnheader" className={cn(CELL, 'font-[var(--font-weight-signature)]')}>
            {say('checks.push.title')}
          </span>
          <span data-push-tail="" className={PUSH_TIMES_TAIL}>
            <span role="columnheader" data-testid="checks-push-last-header" className={CELL} title={lastHeadingLine(lastPush, ended, say)}>
              <LastHeading push={lastPush} say={say} />
            </span>
            <span role="columnheader" aria-label={rangeTitle} className="col-span-2 flex min-w-0 items-center justify-between gap-3">
              <span className={CELL}>{rangeTitle}</span>
              <Button
                variant="ghost"
                size="sm"
                aria-haspopup="dialog"
                data-testid="checks-push-recent-open"
                onClick={() => setOpen(true)}
                className={cn('-my-1 shrink-0 px-2', INK.quiet)}
              >
                <Clock size={ICON_SIZE.sm} aria-hidden />
                {say('checks.push.recent.open', { count: table.recent.length })}
              </Button>
            </span>
          </span>
        </div>
        {rows.map((row) => (
          <div key={row.lane ?? ''} role="row" data-push-row={row.lane === null ? 'whole' : 'lane'} className={cn(COLUMNS, ROW)}>
            <RowName row={row} say={say} />
            <span data-push-tail="" className={PUSH_TIMES_TAIL}>
              <LastCellView row={row} budget={row.lane === null ? budget : null} say={say} />
              <RangeCell row={row} max={max} say={say} />
            </span>
          </div>
        ))}
      </div>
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
 * bound below the repository's top folder, one line that says where the times are read; an
 * unreadable one names the file. Absent when there is nothing to say.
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
  if (state.state === 'absent' || ((state.state === 'none' || state.state === 'noGitFolder') && hookPath === null)) return null;
  const hook = visibleLine(hookPath ?? 'pre-push');
  if (state.state === 'read') {
    return (
      <div data-checks-group="pushTimes" data-push-times="read" className={SUBGRID}>
        <TimesTable table={state.table} path={state.path} hook={hook} say={say} />
      </div>
    );
  }
  return (
    <div data-checks-group="pushTimes" data-push-times={state.state} className="col-span-full flex flex-col">
      <h4 className="flex h-8 items-center gap-2 px-2.5 pt-1.5 text-label font-[var(--font-weight-signature)] text-[color:var(--color-text-tertiary)]">
        <span className="truncate">{say('checks.push.title')}</span>
      </h4>
      {state.state === 'noGitFolder' ? (
        // Not "no record yet": the record may well exist at the repository's top, which this binding does not read.
        <p className={cn(NOTE, 'px-2.5 pt-1 pb-3')} data-testid="checks-push-no-git-folder">
          {say('checks.push.noGitFolder')}
        </p>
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

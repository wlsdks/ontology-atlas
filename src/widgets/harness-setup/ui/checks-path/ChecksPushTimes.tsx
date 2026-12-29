import { useId, useState, type ReactNode } from 'react';

import { visibleLine } from '@/shared/lib/agent-request/visible-text';
import { cn } from '@/shared/lib/cn';
import { Button, CloseButton, Dialog, DialogBody } from '@/shared/ui';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { PushTimesState, PushTimesTable } from '../../model/checks-path/push-times';
import { pushChart, type ChartRow, type PushChart } from './push-chart';
import { rowWords, timeWords, valueWords, type ValueTone } from './push-times-words';
import { PathLine, RECENT_HEADING_ID, RecentPushes, RECORD_FILE, useEndedWords } from './RecentPushes';
import { SectionHead } from './StageSection';

type Say = (key: string, values?: Record<string, string | number>) => string;

const NOTE = 'text-pretty text-body text-[color:var(--color-text-tertiary)]';
/** The axis over the bars, and one bar's row, in rem: the goal's line is as tall as both together. */
const AXIS_REM = 1.75;
const ROW_REM = 2.375;
/** The goal's words stand left of its line where they have this share of the axis, else right of it. */
const WORDS_FIT_FROM = 0.45;
const ZERO_FITS_FROM = 0.12;

const VALUE_INK: Record<ValueTone, string> = {
  time: 'text-[color:var(--color-text-secondary)]',
  over: 'text-[color:var(--color-status-warning)]',
  failed: 'text-[color:var(--color-danger-text)]',
  quiet: 'text-[color:var(--color-text-tertiary)]',
};
const BAR = 'absolute top-1/2 h-2.5 min-w-1 -translate-y-1/2 rounded-micro';
const THIS_TIME = 'bg-[color:var(--color-indigo-accent)]';
const RECENT = 'bg-[color:var(--color-overlay-3)]';

const share = (seconds: number, end: number) => `${end === 0 ? 0 : (seconds / end) * 100}%`;

function thisTimeInk({ lane, last }: ChartRow): string {
  if (last.kind === 'failed') return 'bg-[color:var(--color-status-danger)]';
  if (lane !== null) return THIS_TIME;
  return last.kind === 'overBudget' ? 'bg-[color:var(--color-status-warning)]' : 'bg-[color:var(--color-text-primary)]';
}

function LaneRow({ row, end, say }: { row: ChartRow; end: number; say: Say }) {
  const whole = row.lane === null;
  const name = whole ? say('checks.push.whole') : visibleLine(row.lane!);
  const value = valueWords(row.last, say);
  const words = rowWords(row, say);
  const ink = whole && value.tone === 'time' ? 'text-[color:var(--color-text-primary)]' : VALUE_INK[value.tone];
  return (
    <li data-push-row={whole ? 'whole' : 'lane'} title={`${name}: ${words}`} className="col-span-full grid h-[2.375rem] grid-cols-subgrid items-center">
      <span className={cn('truncate', whole ? 'text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : 'font-mono text-code text-[color:var(--color-text-secondary)]')}>
        {name}
      </span>
      <span aria-hidden className="relative h-full">
        {row.passes ? (
          <span data-push-passes className={cn(BAR, RECENT)} style={{ left: share(row.passes.low, end), width: share(row.passes.high - row.passes.low, end) }} />
        ) : null}
        {row.seconds !== null ? <span data-push-bar={row.last.kind} className={cn(BAR, 'left-0', thisTimeInk(row))} style={{ width: share(row.seconds, end) }} /> : null}
      </span>
      <span aria-hidden data-push-last={row.last.kind} className={cn('text-right text-body tabular-nums whitespace-nowrap', whole && 'font-[var(--font-weight-emphasis)]', ink)}>
        {value.text}
      </span>
      <span className="sr-only">{words}</span>
    </li>
  );
}

/** Zero at the axis' start, and the goal as a dashed line through every row, or the axis' own end without one. */
function Axis({ chart, say }: { chart: PushChart; say: Say }) {
  const { goal, end, rows } = chart;
  const at = goal === null || end === 0 ? 1 : goal / end;
  const wordsLeft = at >= WORDS_FIT_FROM;
  return (
    <div aria-hidden className="col-span-full grid h-7 grid-cols-subgrid items-center text-label text-[color:var(--color-text-tertiary)]">
      <span className="relative col-start-2 h-full">
        {at >= ZERO_FITS_FROM ? <span className="absolute inset-y-0 left-0 flex items-center">{say('checks.push.time.seconds', { seconds: 0 })}</span> : null}
        {goal === null ? (
          <span className="absolute inset-y-0 right-0 flex items-center">{timeWords(end, say)}</span>
        ) : (
          <span
            data-push-goal
            className="pointer-events-none absolute top-0 z-[1] border-l border-dashed border-[color:var(--color-text-tertiary)]"
            style={{ left: share(goal, end), height: `${AXIS_REM + rows.length * ROW_REM}rem` }}
          >
            <span className={cn('absolute top-0 flex h-7 items-center whitespace-nowrap', wordsLeft ? 'right-2' : 'left-2')}>{say('checks.push.goal', { time: timeWords(goal, say) })}</span>
          </span>
        )}
      </span>
    </div>
  );
}

function KeyItem({ swatch, children }: { swatch: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-2">
      <span className={cn('h-2.5 w-4.5 rounded-micro', swatch)} />
      {children}
    </span>
  );
}

function PushTimesChart({ table, path, hook, say }: { table: PushTimesTable; path: string | null; hook: string; say: Say }) {
  const headingId = useId();
  const [recentOpen, setRecentOpen] = useState(false);
  const ended = useEndedWords();
  const chart = pushChart(table);
  const { lastPush } = table;
  const passes = chart.rows.some((row) => row.passes !== null);
  return (
    <section aria-labelledby={headingId} data-checks-group="pushTimes" data-push-times="read" className="flex min-w-0 flex-col">
      <SectionHead
        id={headingId}
        title={say('checks.push.title')}
        fact={
          <>
            {`· ${ended(lastPush.endedMs)}`}
            {chart.overGoalBy !== null ? (
              <span data-push-over className={cn('ml-2.5', VALUE_INK.over)}>{say('checks.push.overGoal', { time: timeWords(chart.overGoalBy, say) })}</span>
            ) : null}
          </>
        }
        aside={
          <button
            type="button"
            aria-haspopup="dialog"
            data-testid="checks-push-recent-open"
            onClick={() => setRecentOpen(true)}
            className={controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong', className: '-my-0.5 text-body' })}
          >
            <span className="border-b border-[color:var(--color-border-strong)] pb-0.5">{say('checks.push.recent.open', { count: table.recent.length })}</span>
          </button>
        }
      />
      <div data-testid="checks-push-times-chart" className="grid grid-cols-[7rem_minmax(0,1fr)_minmax(4.25rem,auto)] gap-x-4">
        <Axis chart={chart} say={say} />
        <ul aria-labelledby={headingId} className="col-span-full grid grid-cols-subgrid">
          {chart.rows.map((row) => <LaneRow key={row.lane ?? ''} row={row} end={chart.end} say={say} />)}
        </ul>
      </div>
      <div aria-hidden className="mt-3 flex flex-wrap items-center gap-x-4.5 gap-y-1 text-body text-[color:var(--color-text-secondary)]">
        <KeyItem swatch={THIS_TIME}>{say('checks.push.key.thisTime')}</KeyItem>
        {passes ? <KeyItem swatch={RECENT}>{say('checks.push.key.recent')}</KeyItem> : null}
      </div>
      {chart.neverPassed.length > 0 ? (
        <p data-push-never className={cn(NOTE, 'mt-2.5 [overflow-wrap:anywhere]')}>{say('checks.push.neverPassed', { names: chart.neverPassed.map(visibleLine).join(', ') })}</p>
      ) : null}
      <Dialog
        open={recentOpen}
        onClose={() => setRecentOpen(false)}
        size="md"
        labelledBy={RECENT_HEADING_ID}
        testId="checks-recent-pushes-dialog"
        className="flex max-h-[calc(100dvh-var(--chrome-inset)*2)] flex-col overflow-hidden p-0"
      >
        <DialogBody>
          <RecentPushes table={table} path={path} hook={hook} close={<CloseButton label={say('close')} onClick={() => setRecentOpen(false)} className="-mt-1 shrink-0" />} say={say} />
        </DialogBody>
      </Dialog>
    </section>
  );
}

/** Push times has nothing to say in this state, so the commands take the stage's whole width. */
export function hasPushTimes(state: PushTimesState, hookPath: string | null): boolean {
  return state.state === 'read' || state.state === 'unreadable' || (state.state !== 'absent' && hookPath !== null);
}

/**
 * Push's "how long": the last push and each lane it ran as bars on one axis, from the record the
 * repository's own pre-push writes. Without a record the title stands over what is missing and the
 * press that asks an agent to write one; a record Atlas cannot read is named with its path.
 */
export function ChecksPushTimes({
  state,
  hookPath,
  onAskRecord,
  say,
}: {
  state: Exclude<PushTimesState, { state: 'absent' }>;
  /** The pre-push Atlas read, as the repository names it; null when none was read. */
  hookPath: string | null;
  /** Drafts the writer's request into the conversation; null hides the action. */
  onAskRecord: (() => void) | null;
  say: Say;
}) {
  const headingId = useId();
  const hook = visibleLine(hookPath ?? 'pre-push');
  if (state.state === 'read') return <PushTimesChart table={state.table} path={state.path} hook={hook} say={say} />;
  return (
    <section aria-labelledby={headingId} data-checks-group="pushTimes" data-push-times={state.state} className="flex min-w-0 flex-col">
      <SectionHead id={headingId} title={say('checks.push.title')} />
      {state.state === 'noGitFolder' ? (
        // Not "no push yet": the record may well exist at the repository's top, which this binding does not read.
        <p className={NOTE} data-testid="checks-push-no-git-folder">{say('checks.push.noGitFolder')}</p>
      ) : state.state === 'none' ? (
        <div className="flex max-w-[40rem] flex-col items-start gap-1">
          <p className="text-body text-[color:var(--color-text-secondary)]">{say('checks.push.noneSeen')}</p>
          <p className={NOTE}>{say('checks.push.none', { hook })}</p>
          {onAskRecord ? (
            <Button variant="outline" size="sm" data-testid="checks-push-ask-record" onClick={onAskRecord} className="mt-2">
              <AtlasIcon name="agents" size={ICON_SIZE.md} />
              {say('checks.push.askRecord')}
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-2" data-testid="checks-push-unreadable">
          <p className={NOTE}>{say('checks.push.unreadable', { file: RECORD_FILE, hook })}</p>
          {state.path ? <PathLine path={state.path} say={say} /> : null}
        </div>
      )}
    </section>
  );
}

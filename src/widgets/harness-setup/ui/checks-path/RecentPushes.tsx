import type { ReactNode } from 'react';
import { useFormatter, useNow } from 'use-intl';

import { visibleLine } from '@/shared/lib/agent-request/visible-text';
import { cn } from '@/shared/lib/cn';

import type { PushRun, PushTimesTable } from '../../model/checks-path/push-times';
import { CopyButton } from './CopyButton';
import { skippedWords, timeWords } from './push-times-words';

type Say = (key: string, values?: Record<string, string | number>) => string;

const MINUTE_MS = 60_000;
export const RECORD_FILE = 'atlas-push-times.tsv';
export const RECENT_HEADING_ID = 'checks-recent-pushes-title';
const INK = {
  value: 'text-[color:var(--color-text-secondary)]',
  quiet: 'text-[color:var(--color-text-tertiary)]',
  error: 'text-[color:var(--color-danger-text)]',
  warning: 'text-[color:var(--color-status-warning)]',
} as const;

/** When a push ended, against a clock that ticks once a minute; a future end reads as now. */
export function useEndedWords(): (endedMs: number) => string {
  const format = useFormatter();
  const now = useNow({ updateInterval: MINUTE_MS });
  return (endedMs) => format.relativeTime(new Date(Math.min(endedMs, now.getTime())), now);
}

/** The record's path as shown: one line, without characters a reader cannot see; Copy copies it so too. */
export function PathLine({ path, say }: { path: string; say: Say }) {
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

function recentTime(push: PushRun, say: Say): { text: string; tone: keyof typeof INK } {
  const time = timeWords(push.seconds, say);
  if (push.outcome === 'fail') return { text: say('checks.push.status.failed', { time }), tone: 'error' };
  if (push.budgetSeconds !== null && push.seconds > push.budgetSeconds) {
    return { text: say('checks.push.overBudget', { time, budget: timeWords(push.budgetSeconds, say) }), tone: 'warning' };
  }
  return { text: time, tone: 'value' };
}

/** The dialog's body: the last pushes, newest first, and the file they were read from. */
export function RecentPushes({ table, path, hook, close, say }: { table: PushTimesTable; path: string | null; hook: string; close: ReactNode; say: Say }) {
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
        <p className={cn('text-pretty text-label', INK.quiet)}>{say('checks.push.source', { file: RECORD_FILE, hook })}</p>
        {path ? <PathLine path={path} say={say} /> : null}
      </div>
    </div>
  );
}

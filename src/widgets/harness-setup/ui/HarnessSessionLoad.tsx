import { useId } from 'react';

import { AGENT_TOOL_LABELS } from '@/entities/agent-files';
import { cn } from '@/shared/lib/cn';

import { LOAD_MIN_FILL_PX, loadFraction } from '../lib/loop-layout';
import type { CodexSessionSize, ToolFilter } from '../model/harness-setup';
import { formatBytes } from './harness-setup-format';
import type { TranslateFn } from './harness-setup-item';

/** Codex's default `project_doc_max_bytes`, the scale when only Claude Code's read is known. */
const DEFAULT_CAP_BYTES = 32 * 1024;

function Meter({
  label,
  bytes,
  cap,
  over,
  tick,
  muted,
  title,
}: {
  label: string;
  bytes: number;
  cap: number;
  over: boolean;
  tick: boolean;
  muted: boolean;
  title?: string;
}) {
  return (
    <div data-muted={muted || undefined} className="col-span-3 grid grid-cols-subgrid items-center">
      <span
        title={title}
        className={cn('whitespace-nowrap', muted ? 'text-[color:var(--color-text-quaternary)]' : 'text-[color:var(--color-text-tertiary)]')}
      >
        {label}
      </span>
      <span aria-hidden className="relative h-1 rounded-micro bg-[color:var(--color-overlay-2)]">
        <span
          className={cn(
            'absolute inset-y-0 left-0 rounded-micro',
            over ? 'bg-[color:var(--color-amber-source-a90)]' : muted ? 'bg-[color:var(--color-text-quaternary)]' : 'bg-[color:var(--color-text-tertiary)]',
          )}
          style={{ width: `max(${LOAD_MIN_FILL_PX}px, ${loadFraction(bytes, cap) * 100}%)` }}
        />
        {tick ? <span className="absolute -inset-y-[3px] right-0 w-px bg-[color:var(--color-indigo-line-a40)]" /> : null}
      </span>
      <span className="whitespace-nowrap text-right font-mono tabular-nums">
        <span
          className={
            over
              ? 'text-[color:var(--color-amber-source-text-a95)]'
              : muted
                ? 'text-[color:var(--color-text-quaternary)]'
                : 'text-[color:var(--color-text-secondary)]'
          }
        >
          {formatBytes(bytes)}
        </span>
        {tick ? <span className="text-[color:var(--color-text-quaternary)]"> / {formatBytes(cap)}</span> : null}
      </span>
    </div>
  );
}

/**
 * What each tool reads at session start, under a caption that says so, on one scale: Codex's cap,
 * whose tick ends its track. The numbers are the meaning a screen reader gets; the bars repeat them.
 * A tool the filter leaves out keeps its row, dimmed, so the cells below never move.
 */
export function HarnessSessionLoad({
  claudeBytes,
  codex,
  filter,
  t,
}: {
  claudeBytes: number | null;
  codex: CodexSessionSize | null;
  filter: ToolFilter;
  t: TranslateFn;
}) {
  const captionId = useId();
  if (claudeBytes === null && codex === null) return null;
  const cap = codex?.cap ?? DEFAULT_CAP_BYTES;
  return (
    <div
      role="group"
      aria-labelledby={captionId}
      data-testid="harness-session-sizes"
      className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1 border-b border-[color:var(--color-divider)] px-0.5 pb-2 text-label"
    >
      <p id={captionId} className="col-span-3 pb-0.5 text-[color:var(--color-text-tertiary)]">
        {t('sessionRead')}
      </p>
      {claudeBytes !== null ? (
        <Meter
          label={AGENT_TOOL_LABELS['claude-code']}
          bytes={claudeBytes}
          cap={cap}
          over={false}
          tick={false}
          muted={filter !== null && filter !== 'claude-code'}
        />
      ) : null}
      {codex !== null ? (
        <Meter
          label={AGENT_TOOL_LABELS.codex}
          bytes={codex.used}
          cap={codex.cap}
          over={codex.over}
          tick
          muted={filter !== null && filter !== 'codex'}
          title={t('codexSessionScope')}
        />
      ) : null}
    </div>
  );
}

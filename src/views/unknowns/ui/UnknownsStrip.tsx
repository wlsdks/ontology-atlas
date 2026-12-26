import type { ComponentProps } from 'react';
import { Copy } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';
import { cn } from '@/shared/lib/cn';
import { Button, IconButton } from '@/shared/ui';
import { StateMark } from '@/shared/ui/marks/state-mark';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { UnknownFigure } from '../model/unknown-figures';
import { FIGURE_LABEL, FigureMark } from './state-marks';
import { UnreadMenu } from './UnreadMenu';

const RING_RADIUS = 6;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;
/** What a person moves on, in the order they matter. */
const PERSON_FIGURES = ['question', 'kept', 'needsRun'] as const;
/** A figure's words, spoken alone once the strip has no room for them; the mark and count stay. */
const LABEL_CLASS = '@max-[43rem]/strip:sr-only';

/** How many of the sent lines the running turn has reached. */
function ProgressRing({ done, total }: { done: number; total: number }) {
  return (
    <svg aria-hidden width={16} height={16} viewBox="0 0 16 16" className="flex-none -rotate-90">
      <circle cx="8" cy="8" r={RING_RADIUS} fill="none" stroke="var(--color-overlay-3)" strokeWidth={2} />
      <circle
        cx="8"
        cy="8"
        r={RING_RADIUS}
        fill="none"
        stroke="var(--color-indigo-accent)"
        strokeWidth={2}
        strokeLinecap="round"
        strokeDasharray={RING_LENGTH}
        strokeDashoffset={RING_LENGTH * (1 - (total === 0 ? 0 : done / total))}
        className="transition-[stroke-dashoffset] duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none"
      />
    </svg>
  );
}

export interface CheckState {
  /** The next turn's lines; empty with lines unchecked when every one is in a reserved document. */
  batch: readonly RecordedUnknown[];
  /** Why no turn can start now, or `null`. */
  blockedReason: string | null;
  /** With no agent to send to, the press goes to connect one instead of waiting greyed. */
  connect: { onPress: () => void } | null;
  onCheck: () => void;
  /** A check this page started, while it runs: lines reached of lines sent. */
  progress: { done: number; total: number } | null;
  onStop: (() => void) | null;
}

/** The press that sends the next lines, what stands in its place while they run, or why there is none. */
function Check({ state, unread }: { state: CheckState; unread: number }) {
  const t = useTranslations('unknowns');
  const { batch, blockedReason, connect, onCheck, progress, onStop } = state;
  if (progress) {
    return (
      <span className="flex flex-none items-center gap-2.5">
        <span data-testid="unknowns-checking" role="status" className="flex items-center gap-2 text-body leading-body tabular-nums text-[color:var(--color-text-primary)]">
          <ProgressRing {...progress} />
          {t('reading', { done: progress.done, total: progress.total })}
        </span>
        {onStop ? <Button type="button" variant="outline" size="sm" data-testid="unknowns-stop" onClick={onStop}>{t('stop')}</Button> : null}
      </span>
    );
  }
  if (unread === 0) return null;
  if (batch.length === 0) {
    return <span data-testid="unknowns-settle-none" className="min-w-0 truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{t('settleNone')}</span>;
  }
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      data-testid="unknowns-settle"
      data-settle-needs={connect ? 'agent' : undefined}
      disabled={!connect && blockedReason !== null}
      aria-label={connect ? undefined : t('settleNext', { count: batch.length })}
      aria-describedby={connect ? undefined : 'unknowns-check-note'}
      onClick={connect ? connect.onPress : onCheck}
      className="flex-none"
    >
      {connect ? t('settleNeedsAgent') : t('check', { count: batch.length })}
    </Button>
  );
}

/**
 * One row over the list and the detail: what is not checked yet and the press that checks it, then
 * what a person moves on. Under it, in a quiet line, what the last check or answer left and what
 * leaves the computer while a check can be pressed.
 */
export function UnknownsStrip({ counts, figure, onPickFigure, unread, check, settled, outcome, copy }: {
  counts: Record<UnknownFigure, number>;
  /** The figure of the list's selected line. */
  figure: UnknownFigure;
  onPickFigure: (figure: UnknownFigure) => void;
  unread: Pick<ComponentProps<typeof UnreadMenu>, 'domains' | 'domainName' | 'onPick'>;
  check: CheckState;
  /** Lines the last check of this visit settled, or `null` before one. */
  settled: number | null;
  outcome: string | null;
  copy: { label: string; onPress: () => void } | null;
}) {
  const t = useTranslations('unknowns');
  const checkable = check.progress === null && check.connect === null && check.batch.length > 0;
  const note = checkable ? check.blockedReason ?? t('transfer') : null;
  return (
    <div className="@container/strip relative z-20 flex-none">
      <div data-testid="unknowns-strip" className="flex min-h-9 min-w-0 items-center gap-4 border-b border-[color:var(--color-border-soft)] pb-3 @max-[48.75rem]/page:flex-wrap @max-[48.75rem]/page:gap-y-2">
        {counts.unread > 0 ? (
          <UnreadMenu {...unread} count={counts.unread} current={figure === 'unread'} copy={copy} />
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="unknowns-figure-unread"
            data-count={0}
            aria-pressed={figure === 'unread'}
            onClick={() => onPickFigure('unread')}
            className={cn('-ml-2.5 flex-none px-2.5 text-[color:var(--color-text-tertiary)]', figure === 'unread' && 'bg-[color:var(--color-overlay-2)]')}
          >
            <FigureMark figure="unread" />
            {t(FIGURE_LABEL.unread)}
            <span className="font-mono tabular-nums">0</span>
          </Button>
        )}
        <Check state={check} unread={counts.unread} />
        <div className="ml-auto flex flex-none items-center gap-1 @max-[48.75rem]/page:-ml-2.5 @max-[48.75rem]/page:w-full">
          {PERSON_FIGURES.map((each) => (
            <Button
              key={each}
              type="button"
              variant="ghost"
              size="sm"
              title={t(FIGURE_LABEL[each])}
              data-testid={`unknowns-figure-${each}`}
              data-count={counts[each]}
              aria-pressed={figure === each}
              onClick={() => onPickFigure(each)}
              className={cn('px-2.5', counts[each] === 0 && 'text-[color:var(--color-text-tertiary)]', figure === each && 'bg-[color:var(--color-overlay-2)]')}
            >
              <FigureMark figure={each} />
              <span className={LABEL_CLASS}>{t(FIGURE_LABEL[each])}</span>
              <span className="font-mono tabular-nums">{counts[each]}</span>
            </Button>
          ))}
          {settled !== null ? (
            <span data-testid="unknowns-settled" title={t('settled')} className="flex items-center gap-2 px-2.5 text-body leading-body text-[color:var(--color-text-tertiary)]">
              <StateMark shape="check" />
              <span className={LABEL_CLASS}>{t('settled')}</span>
              <span className="font-mono tabular-nums">{settled}</span>
            </span>
          ) : null}
          {copy ? (
            // With nothing left to check there is no menu to hold the action, and the row has the room.
            <span className={cn('flex', counts.unread > 0 && '@max-[56rem]/strip:hidden')}>
              <IconButton label={copy.label} tone="muted" hoverInk="strong" hoverSurface="lift" data-testid="unknowns-copy-questions" onClick={copy.onPress} className="size-8">
                <Copy size={ICON_SIZE.md} aria-hidden />
              </IconButton>
            </span>
          ) : null}
        </div>
      </div>
      {outcome || note ? (
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 pt-2.5 text-label leading-label">
          {outcome ? <p data-testid="unknowns-outcome" role="status" className="text-[color:var(--color-text-secondary)]">{outcome}</p> : null}
          {note ? <p id="unknowns-check-note" data-testid="unknowns-check-note" className="text-[color:var(--color-text-tertiary)]">{note}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

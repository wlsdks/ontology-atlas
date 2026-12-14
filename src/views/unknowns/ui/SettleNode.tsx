import type { CSSProperties, Ref } from 'react';
import { useTranslations } from 'use-intl';

import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';

import type { TurnDifference } from '../model/turn-difference';
import { StateMark, type StateShape } from '@/shared/ui/marks/state-mark';
import styles from './unknowns-pipeline.module.css';

const RING_RADIUS = 11;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;
const caption = 'text-caption leading-caption';

function AgentGlyph() {
  return (
    <svg aria-hidden width={14} height={14} viewBox="0 0 14 14" className="flex-none">
      <rect x="2" y="3" width="10" height="8" rx="2" fill="none" stroke="currentColor" strokeWidth={1.2} />
      <circle cx="5.2" cy="7" r=".9" fill="currentColor" />
      <circle cx="8.8" cy="7" r=".9" fill="currentColor" />
    </svg>
  );
}

function conceptCount(rows: readonly RecordedUnknown[]): number {
  return new Set(rows.map((row) => row.slug)).size;
}

/** The next turn's lines as slots, a gap where the concept changes; re-filled when the batch does. */
function Tray({ batch }: { batch: readonly RecordedUnknown[] }) {
  const t = useTranslations('unknowns');
  return (
    <div data-testid="unknowns-tray" data-slots={batch.length}>
      <p className={cn(caption, 'mb-1.5 flex justify-between gap-2 text-[color:var(--color-text-tertiary)]')}>
        <span>{t('nextRead')}</span>
        <span className="font-mono tabular-nums">{t('trayConcepts', { count: conceptCount(batch) })}</span>
      </p>
      {/* Keyed by the batch, so a new batch fills its slots again from the left. */}
      <div key={batch.map((row) => `${row.slug}:${row.line}`).join(' ')} className={styles.tray} aria-hidden>
        {batch.map((row, order) => (
          <i
            key={`${row.slug}:${row.line}`}
            className={styles.slot}
            data-turn={order > 0 && batch[order - 1]!.slug !== row.slug}
            style={{ '--slot-order': order } as CSSProperties}
          />
        ))}
      </div>
    </div>
  );
}

const WAFFLE_ORDER: ReadonlyArray<{ part: 'gone' | 'asked' | 'run' | 'same'; shape: StateShape }> = [
  { part: 'gone', shape: 'check' },
  { part: 'asked', shape: 'diamond' },
  { part: 'run', shape: 'half' },
  { part: 'same', shape: 'hollow' },
];

/** One square per line the last turn read, by what became of it. */
function Waffle({ difference }: { difference: TurnDifference }) {
  const t = useTranslations('unknowns');
  const cells = WAFFLE_ORDER.flatMap(({ part, shape }) => Array.from({ length: difference[part] }, () => ({ part, shape })));
  return (
    <div data-testid="unknowns-after-turn" role="status">
      <p className={cn(caption, 'mb-1.5 text-[color:var(--color-text-tertiary)]')}>{t('lastTurn', { count: difference.sent })}</p>
      <div role="img" aria-label={t('lastTurnParts', { gone: difference.gone, asked: difference.asked, run: difference.run, same: difference.same })} className={styles.waffle}>
        {cells.map((cell, order) => (
          <i key={order} data-cell={cell.part} className={styles.waffleCell}>
            <StateMark shape={cell.shape} size={9} />
          </i>
        ))}
      </div>
    </div>
  );
}

function Meta() {
  const t = useTranslations('unknowns');
  return (
    <div className={cn(styles.meta, caption, 'text-[color:var(--color-text-quaternary)]')}>
      <span className={styles.metaLine}>
        <svg aria-hidden width={11} height={11} viewBox="0 0 12 12" className="flex-none">
          <path d="M4 3.5 1.5 6 4 8.5M1.8 6H8a2.5 2.5 0 0 1 0 5H6" fill="none" stroke="currentColor" strokeWidth={1.2} />
        </svg>
        {t('undo')}
      </span>
      <span data-testid="unknowns-transfer" title={t('transferWhy')} className={styles.metaLine}>
        <svg aria-hidden width={11} height={11} viewBox="0 0 12 12" className="flex-none">
          <path d="M2 4h8l-2-2M10 8H2l2 2" fill="none" stroke="currentColor" strokeWidth={1.2} />
        </svg>
        {t('transfer')}
        <span className="sr-only">{t('transferWhy')}</span>
      </span>
    </div>
  );
}

export interface SettleNodeState {
  /** Not read yet lines in the folder; none means there is nothing to send. */
  unread: number;
  /** The next turn's lines; empty with lines unread when every one is in a reserved document. */
  batch: readonly RecordedUnknown[];
  /** Why no turn can start now, or `null`. */
  blockedReason: string | null;
  /** With no agent to send to, the press says so and goes to connect one, instead of waiting greyed. */
  connect: { label: string; onPress: () => void } | null;
  onSettle: () => void;
  /** A settle turn this page started, while it runs: lines reached of lines sent. */
  progress: { done: number; total: number; concepts: number } | null;
  onStop: (() => void) | null;
  /** What the last turn in this folder did. */
  lastTurn: TurnDifference | null;
}

/**
 * The agent between the field and the bins: the next turn's lines as a tray, the press that sends
 * them, and what leaves the computer. While its turn runs, a ring counts the lines it reached.
 */
export function SettleNode({ agentLabel, state, nodeRef }: { agentLabel: string; state: SettleNodeState; nodeRef: Ref<HTMLDivElement> }) {
  const t = useTranslations('unknowns');
  const { unread, batch, blockedReason, connect, onSettle, progress, onStop, lastTurn } = state;
  const agent = (
    <p className="flex min-w-0 items-center gap-1.5 text-label leading-label text-[color:var(--color-text-secondary)]">
      <AgentGlyph />
      <span className="min-w-0 truncate">{agentLabel}</span>
    </p>
  );

  if (progress) {
    const fraction = progress.total === 0 ? 0 : progress.done / progress.total;
    return (
      <div ref={nodeRef} data-node="busy" data-testid="unknowns-node" className={styles.node}>
        {agent}
        <div data-testid="unknowns-band-working" role="status" className="flex items-center gap-2.5">
          <svg aria-hidden width={28} height={28} viewBox="0 0 28 28" className="flex-none -rotate-90">
            <circle cx="14" cy="14" r={RING_RADIUS} fill="none" stroke="var(--color-overlay-3)" strokeWidth={3} />
            <circle
              cx="14"
              cy="14"
              r={RING_RADIUS}
              fill="none"
              stroke="var(--color-indigo-accent)"
              strokeWidth={3}
              strokeLinecap="round"
              strokeDasharray={RING_LENGTH}
              strokeDashoffset={RING_LENGTH * (1 - fraction)}
              className={styles.ringArc}
            />
          </svg>
          <div className="min-w-0">
            <p className="text-body leading-body font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-text-primary)]">
              {t('reading', { done: progress.done, total: progress.total })}
            </p>
            <p className={cn(caption, 'text-[color:var(--color-text-tertiary)]')}>{t('trayConcepts', { count: progress.concepts })}</p>
          </div>
        </div>
        {onStop ? (
          <Button variant="outline" size="sm" data-testid="unknowns-stop" onClick={onStop} className="h-7">{t('stop')}</Button>
        ) : null}
        <Meta />
      </div>
    );
  }

  if (unread === 0) {
    return (
      <div ref={nodeRef} data-node="empty" data-testid="unknowns-node" className={styles.node}>
        {agent}
        {lastTurn ? <Waffle difference={lastTurn} /> : null}
        <Button variant="outline" size="sm" disabled data-testid="unknowns-settle">{t('nothingToRead')}</Button>
      </div>
    );
  }

  return (
    <div ref={nodeRef} data-node="ready" data-testid="unknowns-node" className={styles.node}>
      {agent}
      {lastTurn ? <Waffle difference={lastTurn} /> : batch.length > 0 ? <Tray batch={batch} /> : null}
      {batch.length > 0 && connect ? (
        <Button
          size="sm"
          data-testid="unknowns-settle"
          data-settle-needs="agent"
          onClick={connect.onPress}
          className="atlas-touch-floor h-auto min-h-9 max-w-full py-1.5 whitespace-normal text-balance"
        >
          {connect.label}
        </Button>
      ) : batch.length > 0 ? (
        <Button
          size="sm"
          data-testid="unknowns-settle"
          disabled={blockedReason !== null}
          aria-describedby={blockedReason ? 'unknowns-settle-blocked' : undefined}
          onClick={onSettle}
          className="atlas-touch-floor h-auto min-h-9 max-w-full py-1.5 whitespace-normal text-balance"
        >
          {t('settleNext', { count: batch.length })}
        </Button>
      ) : (
        <p data-testid="unknowns-settle-none" className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('settleNone')}</p>
      )}
      {blockedReason && batch.length > 0 && !connect ? (
        <p id="unknowns-settle-blocked" className="text-label leading-label text-[color:var(--color-text-secondary)]">{blockedReason}</p>
      ) : null}
      <Meta />
    </div>
  );
}

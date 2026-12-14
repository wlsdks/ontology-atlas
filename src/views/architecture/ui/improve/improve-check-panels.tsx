import { useEffect } from 'react';
import { useFormatter, useLocale, useNow } from 'use-intl';

import type { HarnessImproveState } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';

import { formatBytes, formatShare, nextCheckHours } from '../../lib/improve-format';
import { closestKind } from './improve-board';
import { intervalHours } from './ImproveHeaderActions';
import { dateAndTime, kindTitle, shortDate, type ImproveT } from './improve-text';

const MINUTE_MS = 60_000;
const KICKER = 'text-label text-[color:var(--color-text-tertiary)]';
const PANEL_TITLE = 'text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';
const NOTE = 'text-label text-[color:var(--color-text-tertiary)]';

/** A check's progress as a 4px bar: the value moves, nothing else animates. */
export function CheckProgress({ done, total, className }: { done: number; total: number; className?: string }) {
  const fraction = total > 0 ? Math.min(1, done / total) : 0;
  return (
    <span
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
      data-testid="harness-improve-progress"
      className={cn('relative block h-1 overflow-hidden rounded-micro bg-[color:var(--color-overlay-2)]', className)}
    >
      <span className="absolute inset-y-0 left-0 bg-[color:var(--color-indigo-accent)]" style={{ width: `${fraction * 100}%` }} />
    </span>
  );
}

/** Label and value rows: the label tertiary in a fixed column, the value secondary beside it. */
function Facts({ rows, testId }: { rows: { key: string; label: string; value: string }[]; testId?: string }) {
  return (
    <dl data-testid={testId} className="grid grid-cols-[minmax(5rem,auto)_minmax(0,1fr)] gap-x-4 gap-y-2.5">
      {rows.map((row) => (
        <div key={row.key} className="contents">
          <dt className="text-label leading-body text-[color:var(--color-text-tertiary)]">{row.label}</dt>
          <dd className="text-body text-[color:var(--color-text-secondary)]">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Before the first check ends: what a check does on this Mac in four facts, which are the first-check
 * notice (no check starts until they have rendered once), then Check now or, while it runs, how far
 * it has come.
 */
export function FirstCheckPanel({
  state,
  onNoticeRendered,
  onCheckNow,
  t,
}: {
  state: HarnessImproveState;
  onNoticeRendered: (() => void) | null;
  onCheckNow: () => void;
  t: ImproveT;
}) {
  useEffect(() => {
    onNoticeRendered?.();
  }, [onNoticeRendered]);
  const { kind, done, total } = state.status;
  const running = kind === 'checking' || kind === 'paused';
  return (
    <section data-testid="harness-improve-first" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <p className={KICKER}>{t('first.kicker')}</p>
        <h3 className={PANEL_TITLE}>{t('first.title')}</h3>
      </div>
      <div role="note" data-testid="harness-improve-notice">
        <Facts
          rows={(['reads', 'keeps', 'sends', 'changes'] as const).map((key) => ({
            key,
            label: t(`first.${key}.label`),
            value: t(`first.${key}.value`),
          }))}
        />
      </div>
      {running ? (
        <div className="flex flex-col gap-2">
          <CheckProgress done={done} total={total} />
          <p className="text-label tabular-nums text-[color:var(--color-text-secondary)]">{t('first.progress', { done, total })}</p>
        </div>
      ) : (
        <div className="flex flex-col items-start gap-2">
          <Button variant="primary" size="md" data-testid="harness-improve-check-now" onClick={onCheckNow}>
            {t('action.checkNow')}
          </Button>
          <p className={NOTE}>{t('first.hint')}</p>
        </div>
      )}
      <p className={NOTE}>{t('first.settings')}</p>
    </section>
  );
}

/** Nothing to review: when the last check ran, the kind closest to the bar, what it read and when the next can run. */
export function LastCheckPanel({ state, t }: { state: HarnessImproveState; t: ImproveT }) {
  const locale = useLocale();
  const format = useFormatter();
  const now = useNow({ updateInterval: MINUTE_MS });
  const checkedAtMs = state.status.checkedAtMs;
  const closest = closestKind(state);
  const { fromAtMs, toAtMs } = state.read;
  const rows = [
    ...(closest ? [{ key: 'closest', label: t('last.closest'), value: t('last.closestValue', { title: kindTitle(t, closest.kind), share: formatShare(closest.share, locale) }) }] : []),
    ...(fromAtMs !== null && toAtMs !== null ? [{ key: 'period', label: t('last.period'), value: `${shortDate(format, fromAtMs)} – ${shortDate(format, toAtMs)}` }] : []),
    { key: 'start', label: t('last.start'), value: t('last.startValue', { bytes: formatBytes(state.loadedBytes, locale) }) },
    ...(checkedAtMs !== null && state.read.enabled
      ? [{ key: 'next', label: t('last.next'), value: t('last.nextValue', { hours: nextCheckHours(checkedAtMs, now.getTime(), intervalHours(state.read.interval)) }) }]
      : []),
  ];
  return (
    <section data-testid="harness-improve-last" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <p className={KICKER}>{t('last.kicker')}</p>
        {checkedAtMs !== null ? <h3 className={PANEL_TITLE}>{dateAndTime(format, checkedAtMs)}</h3> : null}
      </div>
      <Facts rows={rows} testId="harness-improve-last-facts" />
    </section>
  );
}

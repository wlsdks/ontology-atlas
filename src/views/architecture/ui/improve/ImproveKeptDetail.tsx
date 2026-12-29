import { useFormatter, useLocale } from 'use-intl';

import type { HarnessImproveKeptRow, HarnessImproveWriteError } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { InspectorLayout } from '@/widgets/harness-setup';
import { badgeClass } from '@/shared/ui/badge-class';
import { CountPips, RangeMark, rangeFraction, rangeScaleMax } from '@/shared/ui/measure';

import { formatBytes, formatFigure, WATCH_SESSIONS } from '../../lib/improve-format';
import { kindTitle, shortDate, writeErrorText, type ImproveT } from './improve-text';

const DASH = '—';

/** Up to three figures side by side, each a large number over what it counts. */
function FactsStrip({ facts, testId }: { facts: { key: string; value: string; label: string; ink?: string }[]; testId: string }) {
  return (
    <dl data-testid={testId} className="grid grid-cols-3 border-y border-[color:var(--color-divider)]">
      {facts.map((fact) => (
        <div key={fact.key} data-fact={fact.key} className="flex min-w-0 flex-col-reverse justify-end gap-1 border-r border-[color:var(--color-divider)] py-3 pr-2 pl-2 first:pl-0 last:border-r-0">
          <dt className="text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{fact.label}</dt>
          <dd className={cn('text-title font-[var(--font-weight-emphasis)] tabular-nums', fact.ink ?? 'text-[color:var(--color-text-primary)]')}>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The verdict as a chip: success inks only Helped, amber only Worse. */
export function VerdictChip({ row, t }: { row: HarnessImproveKeptRow; t: ImproveT }) {
  const kind = row.verdict?.kind;
  if (!kind) return null;
  const ink =
    kind === 'helped'
      ? 'bg-[color:var(--color-success-a12)] text-[color:var(--color-success-text-a92)]'
      : kind === 'worse'
        ? 'bg-[color:var(--color-overlay-2)] text-[color:var(--color-status-warning)]'
        : 'bg-[color:var(--color-overlay-2)] text-[color:var(--color-text-secondary)]';
  return (
    <span data-testid="harness-improve-verdict" data-verdict={kind} className={badgeClass({ className: cn('whitespace-nowrap', ink) })}>
      {t(`verdict.${kind}`)}
    </span>
  );
}

/** Pips for the after-sessions so far, and the words; on a board row the count after `·` drops at narrow widths. */
export function KeptWatching({ row, compact = false, t }: { row: HarnessImproveKeptRow; compact?: boolean; t: ImproveT }) {
  const [state, ...rest] = t('since.watching', { count: row.watching ?? 0 }).split(' · ');
  return (
    <span className="inline-flex min-w-0 items-center gap-2 text-label text-[color:var(--color-text-tertiary)]" data-testid="harness-improve-watching">
      <CountPips count={row.watching ?? 0} limit={WATCH_SESSIONS} />
      <span className="min-w-0">
        {state}
        {rest.map((segment) => (
          <span key={segment} className={compact ? 'hidden @min-[64rem]/harness:inline' : undefined}>
            {' · '}
            {segment}
          </span>
        ))}
      </span>
    </span>
  );
}

/** The scale a kept row's marks share: its range, before and after with room past the largest. */
export function keptScale(row: HarnessImproveKeptRow): number {
  return rangeScaleMax([row.verdict?.low ?? null, row.verdict?.high ?? null, row.before, row.after]);
}

/**
 * The selected kept change: its verdict and when it was kept, the figure it is judged on, the range
 * mark with its labels, before and after against the exact bytes it adds, Undo, and the honesty line.
 */
export function ImproveKeptDetail({
  row,
  busy,
  undoError,
  onUndo,
  t,
}: {
  row: HarnessImproveKeptRow;
  busy: boolean;
  /** Why Undo of this change failed, once it did. */
  undoError: { error: HarnessImproveWriteError | null } | null;
  onUndo: () => void;
  t: ImproveT;
}) {
  const locale = useLocale();
  const format = useFormatter();
  const max = keptScale(row);
  const low = row.verdict?.low ?? null;
  const high = row.verdict?.high ?? null;
  const figure = (value: number | null) => (value === null ? DASH : formatFigure(row.kind, value, locale));
  const afterAt = rangeFraction(row.after, max);
  const bandFrom = rangeFraction(low, max);
  const bandTo = rangeFraction(high, max);
  const helped = row.verdict?.kind === 'helped';
  return (
    <section data-testid="harness-improve-kept-detail" data-kind={row.kind} aria-label={kindTitle(t, row.kind)} className="flex min-h-0 flex-1 flex-col">
      <InspectorLayout
        head={
          <div className="flex flex-col gap-1.5">
            <p className="flex flex-wrap items-center gap-2 text-label text-[color:var(--color-text-tertiary)]">
              <VerdictChip row={row} t={t} />
              <span>{t('kept.date', { date: shortDate(format, row.atMs) })}</span>
              {row.edited ? <span data-testid="harness-improve-edited">· {t('since.edited')}</span> : null}
            </p>
            <h3 className="text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{kindTitle(t, row.kind)}</h3>
          </div>
        }
        foot={
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <Button variant="outline" size="md" disabled={busy} data-testid="harness-improve-kept-undo" onClick={onUndo}>
                {t('action.undo')}
              </Button>
              <span className="text-label text-[color:var(--color-text-tertiary)]">{t('kept.undoHint')}</span>
            </div>
            {undoError ? (
              <p role="alert" data-testid="harness-improve-error" className="text-body text-[color:var(--color-status-warning)]">
                {writeErrorText(t, undoError.error, row.file)}
              </p>
            ) : null}
          </div>
        }
      >
      <p className="text-label text-[color:var(--color-text-secondary)]">{t('kept.lowerBetter', { figure: t(`figures.${row.kind}.name`) })}</p>
      <div className="flex flex-col gap-1 py-1" data-testid="harness-improve-range">
        <div className="relative h-4 text-caption tabular-nums text-[color:var(--color-text-tertiary)]">
          {bandFrom !== null && low !== null ? <span className="absolute -translate-x-1/2" style={{ left: `${bandFrom * 100}%` }}>{figure(low)}</span> : null}
          {bandTo !== null && high !== null ? <span className="absolute -translate-x-1/2" style={{ left: `${bandTo * 100}%` }}>{figure(high)}</span> : null}
        </div>
        <RangeMark low={low} high={high} before={row.before} after={row.after} max={max} verdict={row.verdict?.kind ?? null} />
        <div className="relative h-4 text-caption">
          {afterAt !== null ? (
            <span className={cn('absolute -translate-x-1/2 whitespace-nowrap', helped ? 'text-[color:var(--color-success-text-a92)]' : 'text-[color:var(--color-text-secondary)]')} style={{ left: `${afterAt * 100}%` }}>
              {t('kept.after', { value: figure(row.after) })}
            </span>
          ) : null}
          {bandFrom !== null && bandTo !== null ? (
            <span className="absolute -translate-x-1/2 whitespace-nowrap text-[color:var(--color-text-tertiary)]" style={{ left: `${((bandFrom + bandTo) / 2) * 100}%` }}>
              {t('kept.range')}
            </span>
          ) : null}
        </div>
      </div>
      {row.verdict === null ? (
        <div className="flex flex-col gap-1">
          <KeptWatching row={row} t={t} />
          <p className="text-label text-[color:var(--color-text-secondary)]">{t('kept.measure', { figure: t(`figures.${row.kind}.name`) })}</p>
        </div>
      ) : null}
      <FactsStrip
        testId="harness-improve-before-after"
        facts={[
          { key: 'before', value: figure(row.before), label: t('kept.beforeAvg', { count: row.beforeSessions }) },
          {
            key: 'after',
            value: row.verdict === null ? DASH : figure(row.after),
            label: t('kept.afterAvg', { count: row.verdict?.sessions ?? row.watching ?? 0 }),
            ink: helped ? 'text-[color:var(--color-success-text-a92)]' : undefined,
          },
          ...(row.bytesAdded > 0 ? [{ key: 'bytes', value: `+${formatBytes(row.bytesAdded, locale)}`, label: t('kept.exact') }] : []),
        ]}
      />
      <p className="text-label text-[color:var(--color-text-tertiary)]">{t('since.honesty')}</p>
      </InspectorLayout>
    </section>
  );
}

import { useTranslations } from 'use-intl';

import { clockX } from '@/shared/lib/work-status/signals/clock-lanes';

import { RUN_AXIS_PX } from './row-geometry';

/** The left edge of the text column: past the figure, the lane numbers and the time column. */
export const RUN_TEXT_LEFT = 'calc(16px + var(--work-run-figure-w) + var(--work-run-figure-gutter) + var(--work-run-time-col) + 16px)';

const MINUTE_MS = 60_000;
/** The clock's grid: ten and five minutes ago. */
const GRID_MINUTES = [10, 5] as const;
const LABEL_CLASS = 'absolute top-2 whitespace-nowrap text-body leading-body text-[color:var(--color-text-tertiary)] tabular-nums';

/** The two grid lines, behind every row of a panel, at ten and five minutes ago. */
export function ClockGrid({ width, nowMs, top = 0 }: { width: number; nowMs: number; top?: number }) {
  if (width <= 0) return null;
  return (
    <>
      {GRID_MINUTES.map(minutes => (
        <span
          key={minutes}
          aria-hidden
          className="pointer-events-none absolute bottom-0 w-px bg-[color:var(--color-border-soft)]"
          style={{ top, left: 16 + Math.round(clockX(nowMs - minutes * MINUTE_MS, nowMs, width)) }}
        />
      ))}
    </>
  );
}

/** One sample of each mark, drawn as the figure draws it. */
function KeySwatch({ kind }: { kind: 'hands' | 'now' | 'done' }) {
  return (
    <svg aria-hidden width={16} height={10} className="flex-none">
      {kind === 'hands' ? <path d="M0,10 L4,2 L12,0 L16,10 Z" fill="var(--work-run-silhouette)" /> : null}
      {kind === 'now' ? <rect x={0} y={3} width={16} height={4} fill="var(--work-run-live)" /> : null}
      {kind === 'done' ? [0, 6, 11].map(x => <rect key={x} x={x} y={3} width={3} height={4} fill="var(--work-run-trail-new)" />) : null}
    </svg>
  );
}

/**
 * The axis row over the list: fifteen minutes ago at the clock's left, ten and five centred on
 * their grid lines, now at its right; and the key at the text column's left edge.
 */
export function ClockAxis({ width, nowMs }: { width: number; nowMs: number }) {
  const t = useTranslations('workStatus.clock');
  return (
    <div data-testid="running-clock" className="relative flex-none" style={{ height: RUN_AXIS_PX }}>
      {width > 0 ? (
        <div aria-hidden className="absolute inset-y-0 left-4" style={{ width }}>
          <span className={LABEL_CLASS} style={{ left: 0 }}>{t('start')}</span>
          {GRID_MINUTES.map(minutes => (
            <span key={minutes} className={`${LABEL_CLASS} -translate-x-1/2`} style={{ left: clockX(nowMs - minutes * MINUTE_MS, nowMs, width) }}>
              {t('mark', { minutes })}
            </span>
          ))}
          <span className={LABEL_CLASS} style={{ right: 0 }}>{t('now')}</span>
        </div>
      ) : null}
      <ul aria-label={t('keyLabel')} className="absolute top-2 flex items-center gap-6 text-body leading-body text-[color:var(--color-text-tertiary)]" style={{ left: RUN_TEXT_LEFT }}>
        <li className="flex items-center gap-2"><KeySwatch kind="hands" />{t('keyHands')}</li>
        <li className="flex items-center gap-2"><KeySwatch kind="now" />{t('keyNow')}</li>
        <li className="flex items-center gap-2"><KeySwatch kind="done" />{t('keyDone')}</li>
      </ul>
    </div>
  );
}

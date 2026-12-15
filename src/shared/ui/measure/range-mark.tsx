import { cn } from '@/shared/lib/cn';

/** How a kept change was judged; `null` while it is still watched. */
export type RangeVerdict = 'helped' | 'same' | 'worse' | 'noSpread' | 'notEnough' | null;

/** The after dot's ink: success only for a real success, amber for worse, neutral ink otherwise. */
const DOT: Readonly<Record<Exclude<RangeVerdict, null> | 'watching', string>> = {
  helped: 'bg-[color:var(--color-status-success)]',
  worse: 'bg-[color:var(--color-amber-source-a90)]',
  same: 'bg-[color:var(--color-text-secondary)]',
  noSpread: 'bg-[color:var(--color-text-secondary)]',
  notEnough: 'bg-[color:var(--color-text-secondary)]',
  watching: 'bg-[color:var(--color-text-secondary)]',
};

/** A value's place on a scale from 0 to `max`, from 0 to 1; null when there is no value. O(1). */
export function rangeFraction(value: number | null, max: number): number | null {
  if (value === null || !Number.isFinite(value) || !(max > 0)) return null;
  return Math.min(1, Math.max(0, value / max));
}

/** The scale a range mark is drawn on: its largest value with a fifth of room after it. */
export function rangeScaleMax(values: readonly (number | null)[]): number {
  const largest = values.reduce<number>((max, value) => (value !== null && Number.isFinite(value) && value > max ? value : max), 0);
  return largest > 0 ? largest * 1.2 : 1;
}

/**
 * A value on its own scale, over a hairline axis: the usual range as a band from `low` to `high`,
 * the average before as a thin tick, and the value after as a dot whose ink says the verdict
 * (`null`: neutral). A missing value draws nothing for that mark. It carries no figure; the
 * figures stand beside it as text.
 */
export function RangeMark({
  low,
  high,
  before,
  after,
  max,
  verdict,
  className,
}: {
  low: number | null;
  high: number | null;
  before: number | null;
  after: number | null;
  max: number;
  verdict: RangeVerdict;
  className?: string;
}) {
  const from = rangeFraction(low, max);
  const to = rangeFraction(high, max);
  const tick = rangeFraction(before, max);
  const dot = rangeFraction(after, max);
  return (
    <span aria-hidden data-range-verdict={verdict ?? 'watching'} className={cn('relative block h-3 w-full', className)}>
      <span data-range-track className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-[color:var(--color-border-strong)]" />
      {from !== null && to !== null && to > from ? (
        <span
          data-range-band
          className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-micro bg-[color:var(--color-text-quaternary)]"
          style={{ left: `${from * 100}%`, width: `${(to - from) * 100}%` }}
        />
      ) : null}
      {tick !== null ? (
        // Secondary ink, so the tick still stands out where it falls inside the band.
        <span data-range-before className="absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-micro bg-[color:var(--color-text-secondary)]" style={{ left: `${tick * 100}%` }} />
      ) : null}
      {dot !== null ? (
        <span
          data-range-after
          className={cn('absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full', DOT[verdict ?? 'watching'])}
          style={{ left: `${dot * 100}%` }}
        />
      ) : null}
    </span>
  );
}

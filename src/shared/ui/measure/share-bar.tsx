import { cn } from '@/shared/lib/cn';

/** `act`: a share past the bar, a proposal. `quiet`: a share the board only reports. */
export type ShareTone = 'act' | 'quiet';

/** A shown share of zero stays empty; any share above it draws at least this fraction of the track. */
const MIN_FILL = 0.008;

/** Where a share stands on a track that ends at `scaleMax`, from 0 to 1. O(1). */
export function shareFraction(share: number, scaleMax: number): number {
  if (!(scaleMax > 0) || !Number.isFinite(share) || share <= 0) return 0;
  return Math.min(1, Math.max(MIN_FILL, share / scaleMax));
}

/**
 * The scale a board of shares is drawn on: the largest share rounded up to the next tenth, from a
 * tenth to the whole. O(shares).
 */
export function shareScaleMax(shares: readonly number[]): number {
  const largest = shares.reduce((max, share) => (Number.isFinite(share) && share > max ? share : max), 0);
  const tenths = Math.ceil(Math.round(largest * 1000) / 100) / 10;
  return Math.min(1, Math.max(0.1, tenths));
}

const HEIGHT: Readonly<Record<ShareTone, string>> = { act: 'h-2.5', quiet: 'h-1.5' };
const FILL: Readonly<Record<ShareTone, string>> = {
  act: 'bg-[color:var(--color-indigo-accent)]',
  quiet: 'bg-[color:var(--color-text-quaternary)]',
};

/**
 * A share of a whole on a track with the bar a share must pass marked as a tick. `share` null draws
 * the empty track and the tick: nothing measured yet. It carries no figure; the figure stands
 * beside it as text.
 */
export function ShareBar({
  share,
  scaleMax,
  threshold,
  tone,
  className,
}: {
  share: number | null;
  scaleMax: number;
  threshold: number;
  tone: ShareTone;
  className?: string;
}) {
  const fill = share === null ? 0 : shareFraction(share, scaleMax);
  const tick = shareFraction(threshold, scaleMax);
  return (
    <span
      aria-hidden
      data-share={share ?? undefined}
      data-bar-threshold={threshold}
      className={cn('relative block w-full rounded-micro bg-[color:var(--color-overlay-2)]', HEIGHT[tone], className)}
    >
      {fill > 0 ? <span data-share-fill className={cn('absolute inset-y-0 left-0 rounded-micro', FILL[tone])} style={{ width: `${fill * 100}%` }} /> : null}
      <span
        data-share-tick
        className="absolute -inset-y-1 w-px bg-[color:var(--color-indigo-line-a40)]"
        style={{ left: `${tick * 100}%` }}
      />
    </span>
  );
}

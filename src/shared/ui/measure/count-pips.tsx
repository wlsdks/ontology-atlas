import { cn } from '@/shared/lib/cn';

/** Pips drawn at most; a count past them shows `+n` beside the last. */
export const PIPS_SHOWN = 12;

/** A pip's side and pitch, and the room a divider takes, in view units (one unit is a fifth of a pip). */
const PIP = 5;
const PIP_PITCH = 7;
const DIVIDER_ROOM = 4;

/** How a count against its limit is drawn. */
export interface PipCount {
  /** Filled pips within the limit. */
  within: number;
  /** Filled pips past the limit, in amber. */
  over: number;
  /** Hollow pips: room left under the limit. */
  empty: number;
  /** The pip index a divider stands before; `null` when the count is within the limit. */
  dividerAt: number | null;
  /** The count past the pips drawn. */
  more: number;
}

/** The pips of `count` against `limit`, at most `shown` drawn. O(1). */
export function pipCount(count: number, limit: number, shown: number = PIPS_SHOWN): PipCount {
  const whole = Math.max(0, Math.floor(count));
  const cap = Math.max(0, Math.floor(limit));
  const drawn = Math.min(Math.max(whole, cap), shown);
  const within = Math.min(whole, cap, drawn);
  const over = Math.min(whole, drawn) - within;
  return {
    within,
    over,
    empty: drawn - within - over,
    dividerAt: whole > cap && cap > 0 && cap < drawn ? cap : null,
    more: whole - Math.min(whole, drawn),
  };
}

function pipX(index: number, dividerAt: number | null): number {
  return index * PIP_PITCH + (dividerAt !== null && index >= dividerAt ? DIVIDER_ROOM : 0);
}

const square = (x: number) => `M${x} 0h${PIP}v${PIP}h${-PIP}z`;
const hollow = (x: number) => `M${x + 0.5} 0.5h${PIP - 1}v${PIP - 1}h${1 - PIP}z`;

function run(from: number, length: number, dividerAt: number | null, draw: (x: number) => string): string {
  let path = '';
  for (let index = from; index < from + length; index += 1) path += draw(pipX(index, dividerAt));
  return path;
}

/**
 * The count form: pips against a limit, a divider at the limit once the count passes it, the pips
 * past it amber. The figure with its limit stands beside it as text.
 */
export function CountPips({ count, limit, className }: { count: number; limit: number; className?: string }) {
  const pips = pipCount(count, limit);
  const drawn = pips.within + pips.over + pips.empty;
  if (drawn === 0) return null;
  const width = pipX(drawn - 1, pips.dividerAt) + PIP;
  return (
    <span className={cn('inline-flex flex-none items-center gap-1.5', className)}>
      <svg
        aria-hidden
        data-pips={`${pips.within}+${pips.over}/${drawn}`}
        viewBox={`0 0 ${width} ${PIP}`}
        style={{ width: `calc(var(--workshop-pip-size) * ${width / PIP})` }}
        className="block h-[var(--workshop-pip-size)] flex-none"
      >
        {pips.within > 0 ? <path d={run(0, pips.within, pips.dividerAt, square)} className="fill-[color:var(--workshop-level-fill)]" /> : null}
        {pips.over > 0 ? <path d={run(pips.within, pips.over, pips.dividerAt, square)} className="fill-[color:var(--workshop-watch)]" /> : null}
        {pips.empty > 0 ? (
          <path d={run(pips.within, pips.empty, pips.dividerAt, hollow)} fill="none" strokeWidth={1} className="stroke-[color:var(--color-text-quaternary)]" />
        ) : null}
        {pips.dividerAt !== null ? <path d={`M${pipX(pips.dividerAt, null) + 1} 0h1v${PIP}h-1z`} className="fill-[color:var(--color-text-tertiary)]" /> : null}
      </svg>
      {pips.more > 0 ? <span className="tabular-nums">+{pips.more}</span> : null}
    </span>
  );
}

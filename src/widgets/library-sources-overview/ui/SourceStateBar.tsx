import { useRef } from "react";

import { cn } from "@/shared/lib/cn";

import { SOURCE_STATE_COUNT, SOURCE_STATE_ORDER, sourceStateFill } from "../model/source-states";
import { useRetargetingTween } from "./use-retargeting-tween";

/** Left and right edges of each state's segment, as shares of the whole: `SOURCE_STATE_COUNT` ends. */
function stateBoundaries(byState: ArrayLike<number>, total: number): number[] {
  const ends: number[] = [];
  let sum = 0;
  for (let i = 0; i < SOURCE_STATE_COUNT; i += 1) {
    sum += byState[i] ?? 0;
    ends.push(total > 0 ? Math.min(1, sum / total) : 0);
  }
  return ends;
}

/** The CSS clip that shows one segment between two drawn ends, with a 1px seam after the one before. */
function segmentClip(start: number, end: number): string {
  const right = (100 - end * 100).toFixed(3);
  const left = (start * 100).toFixed(3);
  return `inset(0 ${right}% 0 calc(${left}% + ${start > 0 ? 1 : 0}px))`;
}

/**
 * One bar per row: a segment per state in `SOURCE_STATE_ORDER`, each a full-width layer clipped to
 * its share, so read in part keeps its hatching at any width. The number beside it is the pages there are.
 */
export function SourceStateBar({
  byState,
  total,
  reduced,
  fromZero,
  title,
  pages,
  className,
}: {
  byState: ArrayLike<number>;
  total: number;
  reduced: boolean;
  /** Counts up from an empty bar, as on a first arrival. */
  fromZero: boolean;
  title: string;
  /** How many of the row's sources have a page, in the reader's digits. */
  pages: string;
  className?: string;
}) {
  const complete = total > 0 && (byState[0] ?? 0) === total;
  const segmentRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const ends = stateBoundaries(byState, total);

  useRetargetingTween(ends, { reduced, from: fromZero ? ends.map(() => 0) : undefined }, (drawn) => {
    let start = 0;
    for (let i = 0; i < SOURCE_STATE_COUNT; i += 1) {
      const end = drawn[i] ?? 0;
      const segment = segmentRefs.current[i];
      if (segment) segment.style.clipPath = segmentClip(start, end);
      start = end;
    }
  });

  return (
    <span className={cn("flex w-full min-w-0 items-center gap-2.5", className)} title={title}>
      <span aria-hidden data-testid="sources-row-bar" className="relative block h-1.5 min-w-0 flex-1 overflow-hidden rounded-full">
        {SOURCE_STATE_ORDER.map((state, i) => (
          <span
            key={state}
            ref={(node) => {
              segmentRefs.current[i] = node;
            }}
            data-state={state}
            className="motion-progress-segment absolute inset-0"
            style={{ background: sourceStateFill(state, complete), clipPath: segmentClip(0, 0) }}
          />
        ))}
      </span>
      <span data-testid="sources-row-pages" className="min-w-9 flex-none whitespace-nowrap text-right tabular-nums text-[color:var(--color-text-primary)]">
        {pages}
      </span>
    </span>
  );
}

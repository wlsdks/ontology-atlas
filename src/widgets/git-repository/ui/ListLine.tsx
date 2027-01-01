import type { CSSProperties, ReactNode } from "react";

import { cn } from "@/shared/lib/cn";
import { GIT_LIST_GROUND } from "@/shared/ui/tokens/git-frame";

import { AFTER_LINES, AFTER_LINES_IN_ROW } from "./row-place";

/** While a branch is dragged (`MergeDrag`), all but its row. */
export const STEPS_BACK = "in-[[data-merge-drag]]:not-data-merge-lifted:opacity-45 motion-safe:in-[[data-merge-drag]]:transition-opacity motion-safe:in-[[data-merge-drag]]:duration-(--motion-fast)";

/**
 * One line of a windowed column, placed by its known top. Its place never eases: reduced motion gives every
 * element a transition of a moment, which would paint the old place for one frame.
 */
export function ListLine({ top, height, className, children, ...rest }: {
  top: number;
  height: number;
  className?: string;
  children?: ReactNode;
} & Omit<React.ComponentProps<"li">, "style">) {
  const place: CSSProperties = { height, transform: `translateY(${top}px)` };
  return (
    <li {...rest} style={place} className={cn("group/row absolute inset-x-0 top-0 flex transition-none", STEPS_BACK, className)}>
      {children}
    </li>
  );
}

/** The word of a day. */
export const DAY = "min-w-0 truncate font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]";

/** The day that the commits under it are of. */
export function DayLine({ top, height, text }: { top: number; height: number; text: string }) {
  return (
    <ListLine top={top} height={height} data-testid="git-day" className={cn("items-center text-body", AFTER_LINES)}>
      <span className={DAY}>{text}</span>
    </ListLine>
  );
}

/** Parts a branch's own commits from those the default branch holds too. */
export function CutLine({ top, height, text }: { top: number; height: number; text: string }) {
  return (
    <ListLine top={top} height={height} data-testid="git-cut" className={cn("items-center text-body", AFTER_LINES)}>
      <span className="min-w-0 truncate text-[color:var(--color-text-secondary)]">{text}</span>
    </ListLine>
  );
}

/** Stays over the history while it is scrolled: which older day the first line in view is of, or which merge brought it, and how many a search found. */
export function StayingHeading({ height, text, beside, count }: { height: number; text: string | null; beside: string | null; count: string | null }) {
  return (
    <li data-testid="git-history-place" style={{ height }} className={cn("sticky top-0 z-1 -ml-(--git-row-out) flex items-center gap-2 pr-5 text-body", AFTER_LINES_IN_ROW, GIT_LIST_GROUND)}>
      {text === null ? null : <span className={cn(DAY, beside !== null && "shrink-0")}>{text}</span>}
      {beside === null ? null : <span className="min-w-0 truncate text-[color:var(--color-text-secondary)]">{beside}</span>}
      {count === null ? null : <span role="status" className={cn("shrink-0 text-[color:var(--color-text-secondary)] tabular-nums", text !== null && "ml-auto")}>{count}</span>}
    </li>
  );
}

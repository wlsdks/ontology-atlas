import type { CSSProperties, ReactNode } from "react";

import { cn } from "@/shared/lib/cn";
import { GIT_LIST_GROUND } from "@/shared/ui/tokens/git-frame";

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

/** Where the titles of the commits start, right of the lane. */
const TITLE = "pl-4.25";
/** The words of a day of the history: 20 high, 6 over its first row. */
const DAY = "items-end gap-2 pb-1.5 text-body";

function DayWords({ text, beside }: { text: string; beside: string | null }) {
  return (
    <>
      <span className="shrink-0 font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{text}</span>
      {beside === null ? null : <span className="min-w-0 truncate text-[color:var(--color-text-tertiary)]">{beside}</span>}
    </>
  );
}

/** One day of the history. */
export function DayHeading({ top, height, text, beside }: { top: number; height: number; text: string; beside: string | null }) {
  return (
    <ListLine top={top} height={height} className={cn(DAY, TITLE)}>
      <DayWords text={text} beside={beside} />
    </ListLine>
  );
}

/** Parts a branch's own commits from those the default branch holds too. */
export function CutLine({ top, height, text }: { top: number; height: number; text: string }) {
  return (
    <ListLine top={top} height={height} data-testid="git-cut" className={cn("items-center text-body", TITLE)}>
      <span className="min-w-0 truncate text-[color:var(--color-text-secondary)]">{text}</span>
    </ListLine>
  );
}

/** Stays over the history while it is scrolled: which day the first line in view is of, or which merge brought it, and how many a search found. */
export function StayingHeading({ height, text, beside, count }: { height: number; text: string; beside: string | null; count: string | null }) {
  return (
    <li data-testid="git-history-place" style={{ height }} className={cn("sticky top-0 z-1 -ml-(--git-row-out) flex pr-5 pl-[calc(var(--git-row-out)+--spacing(4.25))]", GIT_LIST_GROUND, DAY)}>
      <DayWords text={text} beside={beside} />
      {count === null ? null : <span role="status" className="ml-auto shrink-0 text-[color:var(--color-text-tertiary)] tabular-nums">{count}</span>}
    </li>
  );
}
